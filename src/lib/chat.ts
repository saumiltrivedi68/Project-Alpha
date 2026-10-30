import { isAncestor } from './permissions';
import type { Member, TreeNode } from './types';

/*
 * Group chats. Every coordinator, head and sub-head has one group: themselves
 * and everyone below them. These functions mirror the database rules in
 * 0004_group_chats.sql so the screen and the demo agree with it.
 */

export type Reaction = '+1' | 'seen' | 'on_it' | 'thanks';
export const REACTIONS: { id: Reaction; label: string }[] = [
  { id: '+1', label: '+1' },
  { id: 'seen', label: 'Seen' },
  { id: 'on_it', label: 'On it' },
  { id: 'thanks', label: 'Thanks' },
];

export interface ChatGroup {
  id: string;
  spaceId: string;
  leaderMemberId: string;
  announcementsOnly: boolean;
}

export interface ChatFile {
  path: string;
  name: string;
  size: number;
  mime: string;
}

export interface ChatMessage {
  id: string;
  groupId: string;
  spaceId: string;
  authorMemberId: string | null;
  kind: 'text' | 'blocked';
  body: string | null;
  replyToId: string | null;
  taskId: string | null;
  file: ChatFile | null;
  mentionMemberIds: string[];
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  createdAt: string;
}

export interface ChatReaction {
  messageId: string;
  memberId: string;
  reaction: Reaction;
}

export interface ChatState {
  groups: ChatGroup[];
  messages: ChatMessage[];
  reactions: ChatReaction[];
  /** group id -> when I last read it (ISO time) */
  reads: Record<string, string>;
}

export const LEADER_ROLES = ['coordinator', 'head', 'sub_head'];
export const MESSAGE_LIMIT = 4000;

/** Groups this person is in: ones they lead, and ones led by anyone above them. Mirrors in_group(). */
export function groupsFor(me: Member, members: Member[], groups: ChatGroup[]): ChatGroup[] {
  const byId = new Map(members.map((m) => [m.id, m]));
  return groups.filter((g) => {
    const leader = byId.get(g.leaderMemberId);
    if (!leader || !LEADER_ROLES.includes(leader.role)) return false;
    return leader.id === me.id || isAncestor(members, leader.id, me.id);
  });
}

/** The leader and everyone below them. */
export function groupMembers(group: ChatGroup, members: Member[]): Member[] {
  return members.filter((m) => m.id === group.leaderMemberId || isAncestor(members, group.leaderMemberId, m.id));
}

/** "Show Management" for a head's team, "Everyone in Antaragni '26" for the coordinator. */
export function groupName(group: ChatGroup, members: Member[], nodes: TreeNode[], spaceName: string): string {
  const leader = members.find((m) => m.id === group.leaderMemberId);
  if (!leader) return 'Group';
  if (leader.role === 'coordinator') return `Everyone in ${spaceName}`;
  const led = nodes.filter((n) => n.headMemberId === leader.id);
  if (led.length > 0) {
    // The highest team they head names the group.
    const depth = (n: TreeNode) => {
      let d = 0;
      let cur: TreeNode | undefined = n;
      const seen = new Set<string>();
      while (cur?.parentId && !seen.has(cur.id)) {
        seen.add(cur.id);
        cur = nodes.find((x) => x.id === cur!.parentId);
        d += 1;
      }
      return d;
    };
    return [...led].sort((a, b) => depth(a) - depth(b))[0].name;
  }
  return `${leader.name}'s group`;
}

/** People in the group whose first name (or full name) follows an @ in the text. */
export function mentionsIn(body: string, people: Member[]): string[] {
  const text = body.toLowerCase();
  const out = new Set<string>();
  for (const m of people) {
    const full = m.name.toLowerCase();
    const first = full.split(' ')[0];
    const at = (word: string) => new RegExp(`(^|[^\\w@])@${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(text);
    if (at(full.replace(/\s+/g, ' ')) || at(first)) out.add(m.id);
  }
  return [...out];
}

/** Messages others posted after I last read the group. */
export function unreadCount(state: ChatState, groupId: string, meId: string): number {
  const since = state.reads[groupId] ?? '';
  return state.messages.filter(
    (m) => m.groupId === groupId && m.authorMemberId !== meId && !m.deletedAt && m.createdAt > since,
  ).length;
}

/** Messages in a group whose text or file name contains every word searched for. */
export function searchMessages(messages: ChatMessage[], groupId: string, query: string): ChatMessage[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return messages.filter((m) => {
    if (m.groupId !== groupId || m.deletedAt) return false;
    const hay = `${m.body ?? ''} ${m.file?.name ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function isLeader(group: ChatGroup, meId: string): boolean {
  return group.leaderMemberId === meId;
}

export function canPost(group: ChatGroup, meId: string): boolean {
  return !group.announcementsOnly || isLeader(group, meId);
}

// ---------------------------------------------------------------- demo edits

export type ChatApplied = { ok: true; state: ChatState } | { ok: false; error: string };
const no = (error: string): ChatApplied => ({ ok: false, error });

let counter = 0;

export interface PostInput {
  body: string | null;
  replyToId: string | null;
  taskId: string | null;
  file: ChatFile | null;
  kind?: 'text' | 'blocked';
}

/** Posting in the demo, under the same rules as the database. */
export function postMessage(
  state: ChatState,
  me: Member,
  members: Member[],
  groupId: string,
  input: PostInput,
  now: string,
): ChatApplied {
  const group = groupsFor(me, members, state.groups).find((g) => g.id === groupId);
  if (!group) return no('You are not in this group.');
  if ((input.kind ?? 'text') === 'text' && !canPost(group, me.id)) return no('Only the leader can post in this group.');
  const body = input.body?.trim() || null;
  if (!body && !input.file) return no('Write a message or attach a file.');
  if (body && body.length > MESSAGE_LIMIT) return no(`Keep messages under ${MESSAGE_LIMIT} characters.`);
  if (input.replyToId && !state.messages.some((m) => m.id === input.replyToId && m.groupId === groupId)) {
    return no('A reply must be to a message in the same group.');
  }
  const message: ChatMessage = {
    id: `msg-new-${(counter += 1)}`,
    groupId,
    spaceId: group.spaceId,
    authorMemberId: me.id,
    kind: input.kind ?? 'text',
    body,
    replyToId: input.replyToId,
    taskId: input.taskId,
    file: input.file,
    mentionMemberIds: body ? mentionsIn(body, groupMembers(group, members)) : [],
    editedAt: null,
    deletedAt: null,
    pinnedAt: null,
    createdAt: now,
  };
  return { ok: true, state: { ...state, messages: [...state.messages, message], reads: { ...state.reads, [groupId]: now } } };
}

export function editMessage(state: ChatState, me: Member, members: Member[], id: string, body: string, now: string): ChatApplied {
  const m = state.messages.find((x) => x.id === id);
  if (!m || m.deletedAt) return no('That message no longer exists.');
  if (m.authorMemberId !== me.id) return no('Only the author can edit or delete a message.');
  const text = body.trim();
  if (!text && !m.file) return no('Write something, or delete the message instead.');
  if (text.length > MESSAGE_LIMIT) return no(`Keep messages under ${MESSAGE_LIMIT} characters.`);
  const group = state.groups.find((g) => g.id === m.groupId);
  const mentions = group && text ? mentionsIn(text, groupMembers(group, members)) : [];
  return {
    ok: true,
    state: { ...state, messages: state.messages.map((x) => (x.id === id ? { ...x, body: text || null, editedAt: now, mentionMemberIds: mentions } : x)) },
  };
}

export function deleteMessage(state: ChatState, me: Member, id: string, now: string): ChatApplied {
  const m = state.messages.find((x) => x.id === id);
  if (!m || m.deletedAt) return no('That message no longer exists.');
  if (m.authorMemberId !== me.id) return no('Only the author can edit or delete a message.');
  return {
    ok: true,
    state: {
      ...state,
      messages: state.messages.map((x) => (x.id === id ? { ...x, body: null, file: null, mentionMemberIds: [], deletedAt: now } : x)),
    },
  };
}

export function pinMessage(state: ChatState, me: Member, id: string, pinned: boolean, now: string): ChatApplied {
  const m = state.messages.find((x) => x.id === id);
  const group = m && state.groups.find((g) => g.id === m.groupId);
  if (!m || !group) return no('That message no longer exists.');
  if (!isLeader(group, me.id)) return no('Only the group leader can pin messages.');
  return { ok: true, state: { ...state, messages: state.messages.map((x) => (x.id === id ? { ...x, pinnedAt: pinned ? now : null } : x)) } };
}

export function toggleReaction(state: ChatState, me: Member, members: Member[], messageId: string, reaction: Reaction): ChatApplied {
  const m = state.messages.find((x) => x.id === messageId);
  if (!m || !groupsFor(me, members, state.groups).some((g) => g.id === m.groupId)) return no('You are not in this group.');
  const mine = state.reactions.some((r) => r.messageId === messageId && r.memberId === me.id && r.reaction === reaction);
  const reactions = mine
    ? state.reactions.filter((r) => !(r.messageId === messageId && r.memberId === me.id && r.reaction === reaction))
    : [...state.reactions, { messageId, memberId: me.id, reaction }];
  return { ok: true, state: { ...state, reactions } };
}

export function setAnnouncements(state: ChatState, me: Member, groupId: string, on: boolean): ChatApplied {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group || !isLeader(group, me.id)) return no('Only the group leader can change who may post.');
  return { ok: true, state: { ...state, groups: state.groups.map((g) => (g.id === groupId ? { ...g, announcementsOnly: on } : g)) } };
}

/** The group an "I'm blocked" notice goes to: the owner's boss's group, else the owner's own. */
export function blockedNoticeGroup(state: ChatState, ownerId: string | null, members: Member[]): ChatGroup | null {
  const owner = members.find((m) => m.id === ownerId);
  if (!owner) return null;
  return (
    state.groups.find((g) => g.leaderMemberId === owner.parentMemberId) ??
    state.groups.find((g) => g.leaderMemberId === owner.id) ??
    null
  );
}
