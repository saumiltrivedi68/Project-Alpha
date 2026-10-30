'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as C from '@/lib/chat';
import type { ChatFile, ChatState, Reaction } from '@/lib/chat';
import { friendlyError } from '@/lib/dbErrors';
import { demoChat } from '@/lib/demoChat';
import type { EditOutcome, Editor } from '@/lib/edits';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { createClient } from '@/lib/supabase/client';
import { parseAttachment, safeFileName } from '@/lib/validate';

export interface ChatApi {
  state: ChatState | null;
  /** Set when the chats could not be loaded. */
  loadError: string | null;
  post(groupId: string, input: { body: string; replyToId: string | null; taskId: string | null; file: File | null }): Promise<EditOutcome>;
  edit(id: string, body: string): Promise<EditOutcome>;
  remove(id: string): Promise<EditOutcome>;
  pin(id: string, pinned: boolean): Promise<EditOutcome>;
  react(messageId: string, reaction: Reaction): Promise<EditOutcome>;
  setAnnouncements(groupId: string, on: boolean): Promise<EditOutcome>;
  markRead(groupId: string): void;
  /** Marks a task blocked with the reason and tells the owner's boss's group. */
  reportBlocked(taskId: string, reason: string): Promise<EditOutcome>;
  fileUrl(file: ChatFile): Promise<string | null>;
}

const OFFLINE: EditOutcome = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
const MESSAGE_COLUMNS =
  'id, group_id, space_id, author_member_id, kind, body, reply_to_id, task_id, file_path, file_name, file_size, file_mime, mention_member_ids, edited_at, deleted_at, pinned_at, created_at';

type Row = Record<string, any>;

function toState(groups: Row[], messages: Row[], reactions: Row[], reads: Row[]): ChatState {
  return {
    groups: groups.map((g) => ({ id: g.id, spaceId: g.space_id, leaderMemberId: g.leader_member_id, announcementsOnly: g.announcements_only })),
    messages: messages
      .map((m) => ({
        id: m.id,
        groupId: m.group_id,
        spaceId: m.space_id,
        authorMemberId: m.author_member_id,
        kind: m.kind === 'blocked' ? ('blocked' as const) : ('text' as const),
        body: m.body,
        replyToId: m.reply_to_id,
        taskId: m.task_id,
        file: m.file_path ? { path: m.file_path, name: m.file_name ?? 'file', size: m.file_size ?? 0, mime: m.file_mime ?? '' } : null,
        mentionMemberIds: m.mention_member_ids ?? [],
        editedAt: m.edited_at,
        deletedAt: m.deleted_at,
        pinnedAt: m.pinned_at,
        createdAt: m.created_at,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    reactions: reactions.map((r) => ({ messageId: r.message_id, memberId: r.member_id, reaction: r.reaction })),
    reads: Object.fromEntries(reads.map((r) => [r.group_id, r.last_read_at])),
  };
}

/** Group chats for one space: live from Supabase, or sample conversations in the demo. */
export function useChat(snapshot: SpaceSnapshot, editor: Editor): ChatApi {
  const router = useRouter();
  const spaceId = snapshot.space.id;
  const demo = snapshot.demo;
  const [state, setState] = useState<ChatState | null>(() => (demo ? demoChat(snapshot) : null));
  const [loadError, setLoadError] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const snapRef = useRef(snapshot);
  snapRef.current = snapshot;

  // ---------------------------------------------------------------- real: load and listen
  const load = useCallback(async () => {
    const supabase = createClient();
    const [g, m, r, rd] = await Promise.all([
      supabase.from('chat_groups').select('id, space_id, leader_member_id, announcements_only').eq('space_id', spaceId),
      supabase.from('chat_messages').select(MESSAGE_COLUMNS).eq('space_id', spaceId).order('created_at', { ascending: false }).limit(1000),
      supabase.from('chat_reactions').select('message_id, member_id, reaction').eq('space_id', spaceId),
      supabase.from('chat_reads').select('group_id, last_read_at').eq('space_id', spaceId),
    ]);
    const failed = [g, m, r, rd].find((x) => x.error);
    if (failed) return setLoadError('Chats could not be loaded. Refresh to try again.');
    setLoadError(null);
    setState(toState(g.data ?? [], m.data ?? [], r.data ?? [], rd.data ?? []));
  }, [spaceId]);

  useEffect(() => {
    if (demo) return;
    void load();
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 250);
    };
    const filter = `space_id=eq.${spaceId}`;
    const channel = supabase
      .channel(`chat-${spaceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reactions', filter }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_groups', filter }, soon)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [demo, load, spaceId]);

  const real = useCallback(
    async (fn: () => PromiseLike<{ error: { message: string } | null; data?: unknown }>, needRows = true): Promise<EditOutcome> => {
      try {
        const { error, data } = await fn();
        if (error) return { ok: false, error: friendlyError(error.message) };
        if (needRows && Array.isArray(data) && data.length === 0) return { ok: false, error: 'You do not have permission to do that.' };
        void load();
        return { ok: true };
      } catch {
        return OFFLINE;
      }
    },
    [load],
  );

  // ---------------------------------------------------------------- demo: apply locally
  const local = useCallback((fn: (s: ChatState) => C.ChatApplied): EditOutcome => {
    const current = stateRef.current;
    if (!current) return { ok: false, error: 'Chats are still loading.' };
    const result = fn(current);
    if (!result.ok) return result;
    stateRef.current = result.state;
    setState(result.state);
    return { ok: true };
  }, []);

  return useMemo<ChatApi>(() => {
    const now = () => new Date().toISOString();
    const me = () => snapRef.current.me;
    const members = () => snapRef.current.members;

    if (demo) {
      return {
        state,
        loadError: null,
        post: async (groupId, input) => {
          let file: ChatFile | null = null;
          if (input.file) {
            const parsed = parseAttachment(input.file);
            if (!parsed.ok) return parsed;
            file = { path: URL.createObjectURL(input.file), name: parsed.value.name, size: parsed.value.sizeBytes, mime: parsed.value.mime };
          }
          return local((s) => C.postMessage(s, me(), members(), groupId, { body: input.body, replyToId: input.replyToId, taskId: input.taskId, file }, now()));
        },
        edit: async (id, body) => local((s) => C.editMessage(s, me(), members(), id, body, now())),
        remove: async (id) => local((s) => C.deleteMessage(s, me(), id, now())),
        pin: async (id, pinned) => local((s) => C.pinMessage(s, me(), id, pinned, now())),
        react: async (messageId, reaction) => local((s) => C.toggleReaction(s, me(), members(), messageId, reaction)),
        setAnnouncements: async (groupId, on) => local((s) => C.setAnnouncements(s, me(), groupId, on)),
        markRead: (groupId) => {
          local((s) => ({ ok: true, state: { ...s, reads: { ...s.reads, [groupId]: now() } } }));
        },
        reportBlocked: async (taskId, reason) => {
          const task = snapRef.current.tasks.find((t) => t.id === taskId);
          if (!task) return { ok: false, error: 'That task no longer exists.' };
          const blocked = await editor.updateTaskStatus(taskId, { status: 'blocked', blockedReason: reason.trim(), notes: task.notes });
          if (!blocked.ok) return blocked;
          const group = stateRef.current && C.blockedNoticeGroup(stateRef.current, task.ownerMemberId, members());
          if (group) {
            local((s) => C.postMessage(s, me(), members(), group.id, { body: reason, replyToId: null, taskId, file: null, kind: 'blocked' }, now()));
          }
          return { ok: true };
        },
        fileUrl: async (file) => file.path,
      };
    }

    const supabase = () => createClient();
    const myId = () => snapRef.current.me.id;
    return {
      state,
      loadError,
      post: async (groupId, input) => {
        const group = stateRef.current?.groups.find((g) => g.id === groupId);
        if (!group) return { ok: false, error: 'You are not in this group.' };
        const body = input.body.trim() || null;
        if (!body && !input.file) return { ok: false, error: 'Write a message or attach a file.' };
        if (body && body.length > C.MESSAGE_LIMIT) return { ok: false, error: `Keep messages under ${C.MESSAGE_LIMIT} characters.` };
        try {
          let file: Row = {};
          if (input.file) {
            const parsed = parseAttachment(input.file);
            if (!parsed.ok) return parsed;
            const path = `chat/${spaceId}/${groupId}/${crypto.randomUUID()}-${safeFileName(input.file.name)}`;
            const up = await supabase().storage.from('attachments').upload(path, input.file, { contentType: parsed.value.mime, upsert: false });
            if (up.error) return { ok: false, error: 'The file could not be uploaded. Check your connection and try again.' };
            file = { file_path: path, file_name: parsed.value.name, file_size: parsed.value.sizeBytes, file_mime: parsed.value.mime };
          }
          const mentions = body ? C.mentionsIn(body, C.groupMembers(group, members())) : [];
          return real(() =>
            supabase()
              .from('chat_messages')
              .insert({ group_id: groupId, space_id: spaceId, author_member_id: myId(), body, reply_to_id: input.replyToId, task_id: input.taskId, mention_member_ids: mentions, ...file })
              .select('id'),
          );
        } catch {
          return OFFLINE;
        }
      },
      edit: async (id, body) => {
        const m = stateRef.current?.messages.find((x) => x.id === id);
        const group = m && stateRef.current?.groups.find((g) => g.id === m.groupId);
        const text = body.trim();
        if (!m || !group) return { ok: false, error: 'That message no longer exists.' };
        if (!text) return { ok: false, error: 'Write something, or delete the message instead.' };
        return real(() =>
          supabase()
            .from('chat_messages')
            .update({ body: text, mention_member_ids: C.mentionsIn(text, C.groupMembers(group, members())) })
            .eq('id', id)
            .select('id'),
        );
      },
      remove: async (id) => real(() => supabase().from('chat_messages').update({ deleted_at: now() }).eq('id', id).select('id')),
      pin: async (id, pinned) => real(() => supabase().from('chat_messages').update({ pinned_at: pinned ? now() : null }).eq('id', id).select('id')),
      react: async (messageId, reaction) => {
        const mine = stateRef.current?.reactions.some((r) => r.messageId === messageId && r.memberId === myId() && r.reaction === reaction);
        return mine
          ? real(() => supabase().from('chat_reactions').delete().eq('message_id', messageId).eq('member_id', myId()).eq('reaction', reaction).select('message_id'))
          : real(() => supabase().from('chat_reactions').insert({ message_id: messageId, member_id: myId(), space_id: spaceId, reaction }).select('message_id'));
      },
      setAnnouncements: async (groupId, on) =>
        real(() => supabase().from('chat_groups').update({ announcements_only: on }).eq('id', groupId).select('id')),
      markRead: (groupId) => {
        const at = now();
        setState((s) => (s ? { ...s, reads: { ...s.reads, [groupId]: at } } : s));
        void supabase()
          .from('chat_reads')
          .upsert({ group_id: groupId, member_id: myId(), space_id: spaceId, last_read_at: at }, { onConflict: 'group_id,member_id' });
      },
      reportBlocked: async (taskId, reason) => {
        const result = await real(() => supabase().rpc('report_blocked', { p_task: taskId, p_reason: reason }), false);
        if (result.ok) router.refresh();
        return result;
      },
      fileUrl: async (file) => {
        const { data } = await supabase().storage.from('attachments').createSignedUrl(file.path, 300);
        return data?.signedUrl ?? null;
      },
    };
  }, [demo, editor, loadError, local, real, router, spaceId, state]);
}
