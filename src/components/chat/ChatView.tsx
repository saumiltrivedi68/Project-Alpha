'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import * as C from '@/lib/chat';
import type { ChatFile, ChatGroup, ChatMessage } from '@/lib/chat';
import { dueLabel } from '@/lib/format';
import type { Member, Task } from '@/lib/types';
import { readableTasks } from '@/lib/views';
import { useEdit } from '../edit/EditContext';
import { nodePath } from '../edit/labels';
import { Icon } from '../Icon';
import { DirectList, DirectPane } from '../dm/DirectView';
import type { DirectApi } from '../dm/useDirect';
import type { ChatApi } from './useChat';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const NOT_E2E =
  'Only people in this group can read it. It is encrypted in transit and at rest, but not end-to-end: whoever runs this Sangam database can read group chats.';

function Body({ text, members }: { text: string; members: Member[] }) {
  // Highlight @First or @First Last for people in the group.
  const names = members.flatMap((m) => [m.name, m.name.split(' ')[0]]).sort((a, b) => b.length - a.length);
  if (names.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))(?![\\w])`, 'gi');
  return (
    <>
      {text.split(pattern).map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="mention">
            {part}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function FilePreview({ file, chat }: { file: ChatFile; chat: ChatApi }) {
  const [url, setUrl] = useState<string | null>(null);
  const image = file.mime.startsWith('image/');
  useEffect(() => {
    let live = true;
    if (image) void chat.fileUrl(file).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [chat, file, image]);
  const open = async () => {
    const u = url ?? (await chat.fileUrl(file));
    if (u) window.open(u, '_blank', 'noopener');
  };
  return (
    <button type="button" className={image ? 'chatImage' : 'chatFile'} onClick={open}>
      {image && url ? (
        <img src={url} alt={file.name} />
      ) : (
        <>
          <Icon name="clip" size={16} />
          <span>{file.name}</span>
        </>
      )}
    </button>
  );
}

function TaskCard({ task, blocked = false }: { task: Task; blocked?: boolean }) {
  const { snapshot, nodes, open } = useEdit();
  return (
    <button type="button" className={`chatTask${blocked ? ' blocked' : ''}`} onClick={() => open({ kind: 'task', taskId: task.id })}>
      <Icon name="board" size={16} />
      <span className="t">
        {task.title}
        <small>{nodePath(nodes, task.nodeId) || 'Another team'}</small>
      </span>
      <span className="s">{task.status === 'blocked' ? 'Blocked' : task.status === 'done' ? 'Done' : task.status === 'doing' ? 'Doing' : 'To do'}</span>
      <span className="d">{dueLabel(task.dueAt, snapshot.today)}</span>
    </button>
  );
}

function MessageLine({
  m,
  group,
  chat,
  people,
  onReply,
}: {
  m: ChatMessage;
  group: ChatGroup;
  chat: ChatApi;
  people: Member[];
  onReply: (m: ChatMessage) => void;
}) {
  const { snapshot } = useEdit();
  const me = snapshot.me;
  const state = chat.state!;
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.body ?? '');
  const [error, setError] = useState<string | null>(null);
  const author = snapshot.members.find((x) => x.id === m.authorMemberId);
  const mine = m.authorMemberId === me.id;
  const replyTo = m.replyToId ? state.messages.find((x) => x.id === m.replyToId) : null;
  const replyAuthor = replyTo && snapshot.members.find((x) => x.id === replyTo.authorMemberId);
  // Only tasks this person may read, as the database would return them.
  const task = m.taskId ? (readableTasks(snapshot).find((t) => t.id === m.taskId) ?? null) : null;
  const reactions = C.REACTIONS.map((r) => ({
    ...r,
    count: state.reactions.filter((x) => x.messageId === m.id && x.reaction === r.id).length,
    mine: state.reactions.some((x) => x.messageId === m.id && x.reaction === r.id && x.memberId === me.id),
  }));
  const report = (r: { ok: boolean; error?: string }) => setError(r.ok ? null : (r.error ?? 'That did not work.'));

  return (
    <div className={`chatLine${mine ? ' me' : ''}${m.kind === 'blocked' ? ' notice' : ''}`} id={`m-${m.id}`}>
      <span className="ts">{time(m.createdAt)}</span>
      <div className="chatMain">
        {replyTo && (
          <div className="re">
            <Icon name="back" size={12} />
            <b>{replyAuthor?.name ?? 'Someone'}</b>
            <span>{replyTo.deletedAt ? 'message deleted' : (replyTo.body ?? replyTo.file?.name ?? '').slice(0, 90)}</span>
          </div>
        )}
        <div>
          <span className="nm">{mine ? 'You' : (author?.name ?? 'Someone who left')}</span>
          {author?.id === group.leaderMemberId && <span className="role">Lead</span>}
          {m.pinnedAt && (
            <span className="pinTag">
              <Icon name="pin" size={12} label="Pinned" />
            </span>
          )}
          {m.deletedAt ? (
            <span className="del">message deleted</span>
          ) : m.kind === 'blocked' ? (
            <span className="tx">marked a task blocked</span>
          ) : editing ? null : (
            m.body && (
              <span className="tx">
                <Body text={m.body} members={people} />
              </span>
            )
          )}
          {m.editedAt && !m.deletedAt && <span className="edited">edited</span>}
        </div>
        {editing && (
          <div className="editBox">
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Edit message" maxLength={C.MESSAGE_LIMIT} />
            <div className="buttonRow">
              <button
                type="button"
                className="button small"
                onClick={async () => {
                  const r = await chat.edit(m.id, draft);
                  report(r);
                  if (r.ok) setEditing(false);
                }}
              >
                Save
              </button>
              <button type="button" className="button small secondary" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {!m.deletedAt && m.file && <FilePreview file={m.file} chat={chat} />}
        {!m.deletedAt && task && <TaskCard task={task} blocked={m.kind === 'blocked'} />}
        {!m.deletedAt && m.taskId && !task && <p className="muted">Linked to a task you cannot open.</p>}
        {!m.deletedAt && m.kind === 'blocked' && m.body && <p className="why">“{m.body}”</p>}
        {!m.deletedAt && (
          <div className="rx">
            {reactions
              .filter((r) => r.count > 0 || menu)
              .map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={r.mine}
                  className={r.mine ? 'on' : ''}
                  onClick={async () => report(await chat.react(m.id, r.id))}
                >
                  {r.label}
                  {r.count > 0 && <b>{r.count}</b>}
                </button>
              ))}
            {menu && (
              <>
                <button type="button" onClick={() => onReply(m)}>
                  Reply
                </button>
                {mine && m.body && (
                  <button type="button" onClick={() => (setDraft(m.body ?? ''), setEditing(true), setMenu(false))}>
                    Edit
                  </button>
                )}
                {mine && (
                  <button type="button" onClick={async () => report(await chat.remove(m.id))}>
                    Delete
                  </button>
                )}
                {C.isLeader(group, me.id) && (
                  <button type="button" onClick={async () => report(await chat.pin(m.id, !m.pinnedAt))}>
                    {m.pinnedAt ? 'Unpin' : 'Pin'}
                  </button>
                )}
              </>
            )}
            <button type="button" className="more" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>
              <Icon name="more" size={16} label={menu ? 'Fewer actions' : 'React, reply and more'} />
            </button>
          </div>
        )}
        {error && (
          <p className="errorText" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function Composer({ group, chat, people, replyTo, onDoneReply }: {
  group: ChatGroup;
  chat: ChatApi;
  people: Member[];
  replyTo: ChatMessage | null;
  onDoneReply: () => void;
}) {
  const { snapshot, nodes } = useEdit();
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [taskId, setTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const tasks = useMemo(() => readableTasks(snapshot).filter((t) => t.status !== 'done'), [snapshot]);
  const replyAuthor = replyTo && snapshot.members.find((m) => m.id === replyTo.authorMemberId);

  useEffect(() => {
    if (replyTo) ref.current?.focus();
  }, [replyTo]);

  // @mention suggestions for the word being typed.
  const typed = /(?:^|\s)@(\w*)$/.exec(text)?.[1];
  const suggestions =
    typed === undefined ? [] : people.filter((p) => p.id !== snapshot.me.id && p.name.toLowerCase().startsWith(typed.toLowerCase())).slice(0, 5);

  async function send() {
    setBusy(true);
    const r = await chat.post(group.id, { body: text, replyToId: replyTo?.id ?? null, taskId: taskId || null, file });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setText('');
    setFile(null);
    setTaskId('');
    onDoneReply();
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!busy) void send();
    }
  }

  return (
    <div className="composer">
      <p className="notice">
        <Icon name="shield" size={14} />
        <span>{NOT_E2E}</span>
      </p>
      {replyTo && (
        <div className="chip">
          <Icon name="back" size={14} />
          Replying to {replyAuthor?.name ?? 'someone'}: {(replyTo.body ?? replyTo.file?.name ?? '').slice(0, 60)}
          <button type="button" className="iconButton" onClick={onDoneReply}>
            <Icon name="close" size={14} label="Cancel reply" />
          </button>
        </div>
      )}
      {file && (
        <div className="chip">
          <Icon name="clip" size={14} />
          {file.name}
          <button type="button" className="iconButton" onClick={() => setFile(null)}>
            <Icon name="close" size={14} label="Remove file" />
          </button>
        </div>
      )}
      {suggestions.length > 0 && (
        <ul className="mentionList" aria-label="People to mention">
          {suggestions.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  setText((t) => t.replace(/@(\w*)$/, `@${p.name.split(' ')[0]} `));
                  ref.current?.focus();
                }}
              >
                @{p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="box">
        <label className="iconButton fileInput" title="Attach a photo or file">
          <Icon name="clip" size={18} label="Attach a photo or file" />
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <select className="taskPick" aria-label="Link a task" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
          <option value="">Link a task…</option>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title} · {nodePath(nodes, t.nodeId).split(' / ').at(-1) || 'Another team'}
            </option>
          ))}
        </select>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={C.MESSAGE_LIMIT}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="Message · @ to mention"
          aria-label="Message"
        />
        <button type="button" className="send" onClick={send} disabled={busy || (!text.trim() && !file)}>
          <Icon name="send" size={18} label="Send" />
        </button>
      </div>
      {error && (
        <p className="errorText" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The group chats: a list of groups, and the open conversation. */
export function ChatView({ chat, direct }: { chat: ChatApi; direct: DirectApi }) {
  const { snapshot, nodes } = useEdit();
  const { me, members, space } = snapshot;
  const state = chat.state;
  const mine = useMemo(() => (state ? C.groupsFor(me, members, state.groups) : []), [state, me, members]);
  const named = useMemo(
    () =>
      mine
        .map((g) => ({ group: g, name: C.groupName(g, members, nodes, space.name) }))
        .sort((a, b) => Number(b.group.leaderMemberId === me.id) - Number(a.group.leaderMemberId === me.id) || a.name.localeCompare(b.name)),
    [mine, members, nodes, space.name, me.id],
  );
  // A link such as #chats:group:<id> or #chats:dm:<member id> opens that chat. It is read when
  // the view is created, so the "open the first group" default below never overrides it.
  const fromHash = (): string | null => {
    const [, kind, id] = (typeof window === 'undefined' ? '' : window.location.hash.slice(1)).split(':');
    return kind === 'group' && id ? id : kind === 'dm' && id ? `dm:${id}` : null;
  };
  const [openId, setOpenId] = useState<string | null>(fromHash);
  useEffect(() => {
    const follow = () => {
      const target = fromHash();
      if (target) setOpenId(target);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstUnread = useRef<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const current = named.find((n) => n.group.id === openId) ?? null;

  // On a laptop the first group opens at once; on a phone the list shows first.
  useEffect(() => {
    if (!openId && named.length > 0 && window.matchMedia('(min-width: 1024px)').matches) setOpenId(named[0].group.id);
  }, [named, openId]);

  // Remember where unread starts, then mark the group read and scroll to the end.
  useEffect(() => {
    if (!current || !state) return;
    const since = state.reads[current.group.id] ?? '';
    firstUnread.current =
      state.messages.find((m) => m.groupId === current.group.id && m.createdAt > since && m.authorMemberId !== me.id)?.id ?? null;
    chat.markRead(current.group.id);
    requestAnimationFrame(() => {
      const target = firstUnread.current ? document.getElementById(`m-${firstUnread.current}`) : null;
      if (target && logRef.current) logRef.current.scrollTop = target.offsetTop - logRef.current.offsetTop - 80;
      else if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
    });
    setReplyTo(null);
    setQuery('');
    setSearching(false);
    // Only when the open group changes.
  }, [current?.group.id]);

  // New messages arriving in the open group count as read.
  const count = state?.messages.filter((m) => m.groupId === current?.group.id).length ?? 0;
  useEffect(() => {
    if (current && count > 0) chat.markRead(current.group.id);
  }, [count]);

  if (chat.loadError) return <p className="formError">{chat.loadError}</p>;
  if (!state) return <p className="muted">Loading chats…</p>;
  const dmOpen = openId?.startsWith('dm:') ? openId : null;

  const group = current?.group;
  const people = group ? C.groupMembers(group, members) : [];
  const messages = group ? state.messages.filter((m) => m.groupId === group.id) : [];
  const pinned = messages.filter((m) => m.pinnedAt && !m.deletedAt).sort((a, b) => (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? ''));
  const results = group && searching && query.trim() ? C.searchMessages(state.messages, group.id, query) : null;
  const leader = group && members.find((m) => m.id === group.leaderMemberId);
  const lead = group ? C.isLeader(group, me.id) : false;

  return (
    <div className={`chat${current || dmOpen ? ' hasOpen' : ''}`}>
      <aside className="chatList" aria-label="Your chats">
        {named.length === 0 && (
          <p className="chatListNote">
            No group chat for you yet. Every coordinator, head and sub-head has a group with everyone below them; you join one once the coordinator
            places you in the reporting chain.
          </p>
        )}
        {named.map(({ group: g, name }) => {
          const unread = C.unreadCount(state, g.id, me.id);
          const last = [...state.messages].reverse().find((m) => m.groupId === g.id);
          const lastBy = last && members.find((x) => x.id === last.authorMemberId);
          return (
            <button key={g.id} type="button" className={`chatGroup${g.id === openId ? ' on' : ''}`} onClick={() => setOpenId(g.id)}>
              <span className="n">
                {name}
                {g.announcementsOnly && <small>Announcements</small>}
                {g.leaderMemberId === me.id && <small>You lead</small>}
              </span>
              {unread > 0 && (
                <span className="u" aria-label={`${unread} unread`}>
                  {unread}
                </span>
              )}
              <span className="l">
                {last
                  ? `${lastBy?.id === me.id ? 'You' : (lastBy?.name.split(' ')[0] ?? 'Someone')}: ${last.deletedAt ? 'message deleted' : last.kind === 'blocked' ? 'marked a task blocked' : (last.body ?? last.file?.name ?? '')}`
                  : 'No messages yet'}
              </span>
            </button>
          );
        })}
        <DirectList direct={direct} openId={openId} onOpen={setOpenId} />
      </aside>

      {dmOpen && <DirectPane direct={direct} openId={dmOpen} onOpen={setOpenId} onBack={() => setOpenId(null)} />}

      {group && current && (
        <section className="thread" aria-label={current.name}>
          <div className="thead">
            <button type="button" className="iconButton backToList" onClick={() => setOpenId(null)}>
              <Icon name="back" size={20} label="All groups" />
            </button>
            <div className="theadText">
              <h2>{current.name}</h2>
              <span className="meta">
                {people.length} people · {group.announcementsOnly ? `only ${leader?.name.split(' ')[0] ?? 'the leader'} posts` : 'everyone can post'}
              </span>
            </div>
            <button type="button" className="iconButton" aria-pressed={searching} onClick={() => setSearching((s) => !s)}>
              <Icon name="search" size={18} label="Search this group" />
            </button>
            {lead && (
              <label className="annToggle">
                <input
                  type="checkbox"
                  checked={group.announcementsOnly}
                  onChange={async (e) => {
                    const r = await chat.setAnnouncements(group.id, e.target.checked);
                    setError(r.ok ? null : r.error);
                  }}
                />
                Only I post
              </label>
            )}
          </div>
          {searching && (
            <div className="searchBar">
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search messages and file names in this group" aria-label="Search this group" />
            </div>
          )}
          {pinned.length > 0 && !results && (
            <button
              type="button"
              className="pinBar"
              onClick={() => document.getElementById(`m-${pinned[0].id}`)?.scrollIntoView({ block: 'center' })}
            >
              <Icon name="pin" size={16} />
              <b>{members.find((x) => x.id === pinned[0].authorMemberId)?.name.split(' ')[0] ?? 'Pinned'}:</b>
              <span>{pinned[0].body ?? pinned[0].file?.name}</span>
              {pinned.length > 1 && <small>+{pinned.length - 1} more pinned</small>}
            </button>
          )}
          {error && (
            <p className="formError" role="alert">
              {error}
            </p>
          )}
          <div className="log" ref={logRef}>
            {results ? (
              results.length === 0 ? (
                <p className="muted pad">Nothing in this group matches “{query}”.</p>
              ) : (
                results.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="result"
                    onClick={() => {
                      setSearching(false);
                      requestAnimationFrame(() => document.getElementById(`m-${m.id}`)?.scrollIntoView({ block: 'center' }));
                    }}
                  >
                    <span className="ts">{time(m.createdAt)}</span>
                    <span>
                      <b>{members.find((x) => x.id === m.authorMemberId)?.name ?? 'Someone'}</b> {m.body ?? m.file?.name}
                    </span>
                  </button>
                ))
              )
            ) : messages.length === 0 ? (
              <p className="muted pad">No messages yet. Say hello to the {people.length} people in this group.</p>
            ) : (
              messages.map((m, i) => (
                <Fragment key={m.id}>
                  {(i === 0 || day(messages[i - 1].createdAt) !== day(m.createdAt)) && <div className="day label">{day(m.createdAt)}</div>}
                  {m.id === firstUnread.current && <div className="newmark">New</div>}
                  <MessageLine m={m} group={group} chat={chat} people={people} onReply={setReplyTo} />
                </Fragment>
              ))
            )}
          </div>
          {C.canPost(group, me.id) ? (
            <Composer group={group} chat={chat} people={people} replyTo={replyTo} onDoneReply={() => setReplyTo(null)} />
          ) : (
            <p className="readOnlyNote">
              <Icon name="megaphone" size={16} />
              Only {leader?.name ?? 'the leader'} posts in this group. You can still react.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
