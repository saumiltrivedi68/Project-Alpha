'use client';

import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { DmFile } from '@/lib/e2e/payload';
import { DM_TEXT_LIMIT } from '@/lib/e2e/payload';
import type { Member } from '@/lib/types';
import { useEdit } from '../edit/EditContext';
import { ROLE_LABEL } from '../edit/labels';
import { Icon } from '../Icon';
import { DEMO_LOCKED, DEMO_PASSPHRASE, type DirectApi } from './useDirect';

/** What private messages protect against, and what they do not. Shown wherever they are used. */
export const E2E_LIMITS = [
  'Only you and the other person can read these messages and files: not the coordinator, not heads, not whoever runs this copy of Sangam.',
  'The server can see who messaged whom, when, and roughly how long each message is.',
  'Alerts for private messages say only “New message”.',
  'Private messages cannot be searched, edited or recovered without your passphrase.',
  'This uses libsodium, a widely used and audited library, but Sangam itself has not been independently audited.',
];

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const first = (m: Member | undefined) => m?.name.split(' ')[0] ?? 'them';

function Limits() {
  return (
    <details className="e2eLimits">
      <summary>
        <Icon name="shield" size={14} />
        End-to-end encrypted. What that does and does not cover
      </summary>
      <ul>
        {E2E_LIMITS.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </details>
  );
}

/** The "Private" part of the chat list. */
export function DirectList({ direct, openId, onOpen }: { direct: DirectApi; openId: string | null; onOpen: (id: string) => void }) {
  const { snapshot } = useEdit();
  const name = (id: string) => snapshot.members.find((m) => m.id === id)?.name ?? 'Someone';
  return (
    <div className="dmList">
      <h3 className="label">
        <Icon name="shield" size={14} />
        Private · end-to-end encrypted
      </h3>
      {direct.conversations.map((c) => (
        <button key={c.memberId} type="button" className={`chatGroup${openId === `dm:${c.memberId}` ? ' on' : ''}`} onClick={() => onOpen(`dm:${c.memberId}`)}>
          <span className="n">{name(c.memberId)}</span>
          {c.unread > 0 && (
            <span className="u" aria-label={`${c.unread} unread`}>
              {c.unread}
            </span>
          )}
          <span className="l">
            {direct.keyState !== 'ready'
              ? 'Locked on this device'
              : c.last
                ? `${c.last.mine ? 'You: ' : ''}${c.last.text ?? (c.last.file ? c.last.file.name : 'cannot be read on this key')}`
                : 'No messages yet'}
          </span>
        </button>
      ))}
      <button type="button" className={`chatGroup newDm${openId === 'dm:new' ? ' on' : ''}`} onClick={() => onOpen('dm:new')}>
        <span className="n">
          <Icon name="plus" size={16} />
          New private message
        </span>
      </button>
    </div>
  );
}

function SetUp({ direct, reset = false, onCancel }: { direct: DirectApi; reset?: boolean; onCancel?: () => void }) {
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    if (pass !== again) return setError('The two passphrases do not match.');
    if (!understood) return setError('Tick the box to say you understand what happens if you forget it.');
    setBusy(true);
    const r = reset ? await direct.startOver(pass) : await direct.setUp(pass);
    setBusy(false);
    if (!r.ok) setError(r.error);
  }

  return (
    <div className="e2eSetup">
      <h2>{reset ? 'Start over with a new key' : 'Turn on private messages'}</h2>
      {reset ? (
        <p className="warnText">
          Messages sent to your old key, and messages you sent with it, cannot be read with a new key. They stay unreadable for good.
        </p>
      ) : (
        <p>
          Private messages are encrypted on this device before they are sent, so only you and the person you write to can read them. Your
          key is protected with a passphrase you choose now; you need it on any new phone or laptop.
        </p>
      )}
      <div className="field">
        <label className="field">
          <span className="label">Passphrase</span>
          <input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} aria-describedby="pass-hint" />
        </label>
        <span className="hint" id="pass-hint">
          At least 12 characters. Four or five unrelated words work well, such as “mango ferry lantern quiet”.
        </span>
      </div>
      <label className="field">
        <span className="label">Passphrase again</span>
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </label>
      <label className="check danger">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        <span>
          <b>If I forget this passphrase, my private messages are gone for good.</b>
          Nobody can reset it, not the coordinator and not whoever runs Sangam, because they never see it. I can start again with a new key, but
          old messages will stay unreadable.
        </span>
      </label>
      {error && (
        <p className="formError" role="alert">
          {error}
        </p>
      )}
      <div className="buttonRow">
        <button type="button" className="button" disabled={busy} onClick={go}>
          {busy ? 'Creating your key…' : reset ? 'Make a new key' : 'Turn on private messages'}
        </button>
        {onCancel && (
          <button type="button" className="button secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <Limits />
    </div>
  );
}

function Unlock({ direct }: { direct: DirectApi }) {
  const { snapshot } = useEdit();
  const [pass, setPass] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  if (resetting) return <SetUp direct={direct} reset onCancel={() => setResetting(false)} />;

  async function go() {
    setBusy(true);
    const r = await direct.unlock(pass);
    setBusy(false);
    if (!r.ok) setError(r.error);
  }

  return (
    <div className="e2eSetup">
      <h2>Unlock private messages on this device</h2>
      <p>Your key is saved, locked with your passphrase. Enter it to read and send private messages here.</p>
      {snapshot.demo && snapshot.me.id === DEMO_LOCKED && (
        <p className="hint">In the sample, {snapshot.me.name.split(' ')[0]}’s passphrase is “{DEMO_PASSPHRASE}”.</p>
      )}
      <label className="field">
        <span className="label">Passphrase</span>
        <input
          type="password"
          autoComplete="current-password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void go();
          }}
        />
      </label>
      {error && (
        <p className="formError" role="alert">
          {error}
        </p>
      )}
      <div className="buttonRow">
        <button type="button" className="button" disabled={busy || !pass} onClick={go}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </button>
        <button type="button" className="button quiet" onClick={() => setResetting(true)}>
          Forgot it? Start over
        </button>
      </div>
      <Limits />
    </div>
  );
}

function People({ direct, onOpen }: { direct: DirectApi; onOpen: (id: string) => void }) {
  const { snapshot } = useEdit();
  const [query, setQuery] = useState('');
  const people = snapshot.members
    .filter((m) => m.id !== snapshot.me.id && m.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="dmPeople">
      <label className="field">
        <span className="label">Write to</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" autoFocus />
      </label>
      <ul>
        {people.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onOpen(`dm:${m.id}`)}>
              <span>
                <b>{m.name}</b>
                <small>{ROLE_LABEL[m.role]}</small>
              </span>
              <span className="muted">{direct.keyOf(m.id) ? 'ready' : 'not turned on yet'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FileLink({ file, direct }: { file: DmFile; direct: DirectApi }) {
  const [error, setError] = useState(false);
  return (
    <button
      type="button"
      className="fileLink"
      onClick={async () => {
        const url = await direct.openFile(file);
        if (!url) return setError(true);
        window.open(url, '_blank', 'noopener');
      }}
    >
      <Icon name="clip" size={16} />
      {file.name}
      <small>{error ? 'could not be decrypted' : `${Math.max(1, Math.round(file.size / 1024))} KB`}</small>
    </button>
  );
}

function Thread({ direct, member, onBack }: { direct: DirectApi; member: Member; onBack: () => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [raw, setRaw] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const messages = direct.messages(member.id);
  const theirKey = direct.keyOf(member.id);
  const changed = direct.keyChanged(member.id);

  useEffect(() => {
    direct.markRead(member.id);
    requestAnimationFrame(() => {
      if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
    });
  }, [member.id, messages.length]);

  useEffect(() => {
    let live = true;
    void direct.safetyCode(member.id).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [member.id, theirKey]);

  async function send() {
    setBusy(true);
    const r = await direct.send(member.id, text, file);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setText('');
    setFile(null);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!busy) void send();
    }
  }

  return (
    <section className="thread dm" aria-label={`Private messages with ${member.name}`}>
      <div className="thead">
        <button type="button" className="iconButton backToList" onClick={onBack}>
          <Icon name="back" size={20} label="All chats" />
        </button>
        <div className="theadText">
          <h2>{member.name}</h2>
          <span className="meta">
            <Icon name="shield" size={12} /> End-to-end encrypted
          </span>
        </div>
        <button type="button" className="button small secondary" aria-expanded={showCode} onClick={() => setShowCode(!showCode)} disabled={!code}>
          Safety code
        </button>
        <button type="button" className="iconButton" aria-pressed={raw} onClick={() => setRaw(!raw)} title="Show what the server stores">
          <Icon name="eye" size={18} label="Show what the server stores" />
        </button>
      </div>
      {showCode && code && (
        <div className="safety">
          <p className="mono code">{code}</p>
          <p>
            {first(member)} sees the same 12 digits on their screen if nobody has come between you. Compare them in person or on a call. If they
            differ, do not send anything private.
          </p>
        </div>
      )}
      {changed && (
        <div className="keyChanged" role="alert">
          <p>
            <b>{first(member)}’s key has changed.</b> This happens when they start over with a new key, but it could also mean someone is trying
            to read your messages. Compare safety codes before you send anything private.
          </p>
          <button type="button" className="button small secondary" onClick={() => direct.acceptKey(member.id)}>
            We compared codes, continue
          </button>
        </div>
      )}
      <div className="log" ref={logRef}>
        {raw ? (
          <div className="rawRows">
            <p className="hint">
              This is everything the server stores for this conversation. Without your key and {first(member)}’s, it cannot be turned back into
              text.
            </p>
            {direct.rows(member.id).map((r) => (
              <pre key={r.id}>
                {JSON.stringify(
                  { sender: r.senderMemberId, recipient: r.recipientMemberId, created_at: r.createdAt, nonce: r.nonce, ciphertext: r.ciphertext },
                  null,
                  1,
                )}
              </pre>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <p className="muted pad">No messages yet. What you write here is encrypted on this device before it is sent.</p>
        ) : (
          messages.map((m, i) => (
            <Fragment key={m.id}>
              {(i === 0 || dayOf(messages[i - 1].createdAt) !== dayOf(m.createdAt)) && <div className="day label">{dayOf(m.createdAt)}</div>}
              <div className={`dmLine${m.mine ? ' mine' : ''}`}>
                <div className="bubble">
                  {m.problem ? (
                    <i className="muted">
                      {m.problem === 'earlier-key' ? 'Sent with an earlier key. It cannot be read on your current key.' : 'This message could not be decrypted.'}
                    </i>
                  ) : (
                    <>
                      {m.text && <p>{m.text}</p>}
                      {m.file && <FileLink file={m.file} direct={direct} />}
                    </>
                  )}
                  <span className="ts">
                    {time(m.createdAt)}
                    {m.mine && (
                      <button type="button" className="unsend" onClick={() => void direct.remove(m.id)}>
                        Unsend
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </Fragment>
          ))
        )}
      </div>
      {!theirKey ? (
        <p className="readOnlyNote">
          <Icon name="shield" size={16} />
          {member.name} has not turned on private messages yet. They need to open Chats once and choose a passphrase.
        </p>
      ) : (
        <div className="composer">
          <Limits />
          {file && (
            <div className="chip">
              <Icon name="clip" size={14} />
              {file.name}
              <button type="button" className="iconButton" onClick={() => setFile(null)}>
                <Icon name="close" size={14} label="Remove file" />
              </button>
            </div>
          )}
          <div className="box">
            <label className="iconButton fileInput" title="Attach a photo or file (encrypted too)">
              <Icon name="clip" size={18} label="Attach a photo or file" />
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <textarea
              rows={1}
              value={text}
              maxLength={DM_TEXT_LIMIT}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              placeholder={changed ? 'Compare safety codes first' : `Private message to ${first(member)}`}
              aria-label="Private message"
              disabled={changed}
            />
            <button type="button" className="send" onClick={send} disabled={busy || changed || (!text.trim() && !file)}>
              <Icon name="send" size={18} label="Send" />
            </button>
          </div>
          {error && (
            <p className="errorText" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** The right-hand side when a private conversation, or "New private message", is open. */
export function DirectPane({ direct, openId, onOpen, onBack }: { direct: DirectApi; openId: string; onOpen: (id: string) => void; onBack: () => void }) {
  const { snapshot } = useEdit();
  const memberId = openId.slice(3);
  const member = snapshot.members.find((m) => m.id === memberId);

  let body: React.ReactNode;
  if (direct.keyState === 'loading') body = <p className="muted pad">Loading…</p>;
  else if (direct.keyState === 'error') body = <p className="formError">{direct.loadError}</p>;
  else if (direct.keyState === 'setup') body = <SetUp direct={direct} />;
  else if (direct.keyState === 'unlock') body = <Unlock direct={direct} />;
  else if (memberId === 'new' || !member) body = <People direct={direct} onOpen={onOpen} />;
  // A fresh thread per conversation and viewer, so a draft or an open panel never carries over to someone else.
  else return <Thread key={`${snapshot.me.id}:${member.id}`} direct={direct} member={member} onBack={onBack} />;

  return (
    <section className="thread dm" aria-label="Private messages">
      <div className="thead">
        <button type="button" className="iconButton backToList" onClick={onBack}>
          <Icon name="back" size={20} label="All chats" />
        </button>
        <div className="theadText">
          <h2>{member ? member.name : 'New private message'}</h2>
          <span className="meta">
            <Icon name="shield" size={12} /> End-to-end encrypted
          </span>
        </div>
      </div>
      <div className="log">{body}</div>
      {direct.keyState === 'ready' && !direct.remembered && (
        <p className="readOnlyNote">This browser is not keeping your key, so you will need your passphrase next time.</p>
      )}
    </section>
  );
}
