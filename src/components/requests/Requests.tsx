'use client';

import { useState } from 'react';
import { dueLabel } from '@/lib/format';
import { taskEditRight } from '@/lib/permissions';
import * as R from '@/lib/requests';
import type { RequestKind, Task, TaskRequest } from '@/lib/types';
import { useEdit } from '../edit/EditContext';
import { Icon } from '../Icon';

const stopEnter = (e: React.KeyboardEvent) => {
  // These forms sit inside the task form; Enter must not save the task.
  if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
};

/** "14 Nov" for a YYYY-MM-DD date. */
function day(date: string | null): string {
  if (!date) return 'no date';
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** One request: who asked for what, and the answer, or buttons to answer or withdraw it. */
export function RequestCard({ request, showTask = false }: { request: TaskRequest; showTask?: boolean }) {
  const { snapshot, editor, notify, open } = useEdit();
  const { me, members, space } = snapshot;
  const name = (id: string | null) => members.find((m) => m.id === id)?.name ?? 'Someone';
  const task = snapshot.tasks.find((t) => t.id === request.taskId);
  const answerable = R.canAnswer(me, request, members);
  const mine = request.fromMemberId === me.id;
  const [answering, setAnswering] = useState<null | 'approve' | 'decline'>(null);
  const [note, setNote] = useState('');
  const targets = request.kind === 'handover' ? R.handoverTargets(me, request, members, space) : [];
  const [owner, setOwner] = useState(request.proposedOwnerMemberId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function answer(approve: boolean) {
    if (approve && request.kind === 'handover' && !owner) return setError('Choose who takes the task over.');
    setBusy(true);
    const r = await editor.decideRequest(request.id, approve, note.trim() || null, approve && request.kind === 'handover' ? owner : null);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify(approve ? 'Approved, and the asker is told' : 'Declined, and the asker is told');
  }

  async function withdraw() {
    setBusy(true);
    const r = await editor.withdrawRequest(request.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify('Request withdrawn');
  }

  const what =
    request.kind === 'extension'
      ? `asked for more time, to ${day(request.proposedDue)}${task?.dueAt && request.status === 'pending' ? ` (due ${day(task.dueAt)} now)` : ''}`
      : request.kind === 'help'
        ? 'asked for help'
        : request.proposedOwnerMemberId
          ? `asked to hand it to ${name(request.proposedOwnerMemberId)}`
          : 'asked to hand it to someone else';

  return (
    <article className={`requestCard ${request.kind} ${request.status}`}>
      <div className="requestTop">
        <span className={`requestKind ${request.kind}`}>
          <i aria-hidden="true" />
          {R.REQUEST_LABEL[request.kind]}
        </span>
        <span className={`requestStatus ${request.status}`}>{R.STATUS_LABEL[request.status]}</span>
      </div>
      {showTask && task && (
        <button type="button" className="requestTask" onClick={() => open({ kind: 'task', taskId: task.id })}>
          {task.title}
          <Icon name="chevR" size={16} />
        </button>
      )}
      <p className="requestWhat">
        <b>{mine ? 'You' : name(request.fromMemberId)}</b> {what} <span className="muted">· {when(request.createdAt)}</span>
      </p>
      {request.note && <p className="requestNote">“{request.note}”</p>}
      {request.status !== 'pending' && request.status !== 'withdrawn' && (
        <p className="requestAnswer">
          {request.status === 'approved' ? 'Approved' : 'Declined'} by {request.decidedByMemberId === me.id ? 'you' : name(request.decidedByMemberId)}
          {request.decisionNote && <>: “{request.decisionNote}”</>}
        </p>
      )}

      {answerable && !answering && (
        <div className="buttonRow">
          <button type="button" className="button small" onClick={() => setAnswering('approve')}>
            <Icon name="check" size={16} />
            Approve
          </button>
          <button type="button" className="button small secondary" onClick={() => setAnswering('decline')}>
            Decline
          </button>
        </div>
      )}
      {answerable && answering && (
        <div className="requestAnswerForm" role="group" aria-label={answering === 'approve' ? 'Approve' : 'Decline'}>
          {answering === 'approve' && request.kind === 'handover' && (
            <label className="field">
              <span className="label">Who takes it over</span>
              <select value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Choose…</option>
                {targets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === me.id ? `${m.name} (you)` : m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span className="label">{answering === 'approve' ? 'Note (optional)' : 'Why not, or what to do instead (optional)'}</span>
            <input value={note} maxLength={R.REQUEST_NOTE_LIMIT} onChange={(e) => setNote(e.target.value)} onKeyDown={stopEnter} />
          </label>
          <span className="hint">
            {answering === 'approve'
              ? request.kind === 'extension'
                ? 'The due date changes now.'
                : request.kind === 'handover'
                  ? 'The task moves to them now.'
                  : 'Nothing about the task changes; you are saying you will sort out help.'
              : 'Nothing about the task changes.'}{' '}
            {name(request.fromMemberId)} gets an alert with your answer.
          </span>
          <div className="buttonRow">
            <button type="button" className={`button small${answering === 'decline' ? ' secondary' : ''}`} disabled={busy} onClick={() => answer(answering === 'approve')}>
              {busy ? 'Sending…' : answering === 'approve' ? 'Approve' : 'Decline'}
            </button>
            <button type="button" className="button small quiet" onClick={() => setAnswering(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {mine && request.status === 'pending' && (
        <div className="buttonRow">
          <button type="button" className="button small quiet" disabled={busy} onClick={withdraw}>
            Withdraw
          </button>
        </div>
      )}
      {error && <p className="errorText">{error}</p>}
    </article>
  );
}

/** The owner's "Ask the people above you" buttons and the small form for each. */
function AskButtons({ task }: { task: Task }) {
  const { snapshot, editor, notify } = useEdit();
  const { me, members, space, today } = snapshot;
  const [kind, setKind] = useState<RequestKind | null>(null);
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  const [owner, setOwner] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boss = members.find((m) => m.id === me.parentMemberId);
  // More time and a new owner are only worth asking for when you cannot change them yourself.
  const canChangeItself = taskEditRight(me, task, members) === 'full';
  const kinds: RequestKind[] = canChangeItself ? ['help'] : ['extension', 'help', 'handover'];
  const open = kinds.filter((k) => !R.askBlocker(me, task, snapshot.requests, k));
  if (!boss || open.length === 0) return null;

  async function send() {
    if (!kind) return;
    setBusy(true);
    const r = await editor.askRequest({ taskId: task.id, kind, note, proposedDue: due, proposedOwnerMemberId: owner });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify(`Sent to ${boss!.name}`);
    setKind(null);
    setNote('');
    setDue('');
    setOwner('');
    setError(null);
  }

  if (!kind) {
    return (
      <div className="askRow">
        <span className="label">Ask {boss.name}</span>
        <div className="buttonRow">
          {open.map((k) => (
            <button key={k} type="button" className="button small secondary" onClick={() => setKind(k)}>
              {R.ASK_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="askForm" role="group" aria-label={R.ASK_LABEL[kind]}>
      <span className="label">{R.ASK_LABEL[kind]}</span>
      {kind === 'extension' && (
        <label className="field">
          <span className="label">New date you need</span>
          <input type="date" value={due} min={task.dueAt ?? today} onChange={(e) => setDue(e.target.value)} onKeyDown={stopEnter} />
          {task.dueAt && (
            <span className="hint">
              Due now: {day(task.dueAt)} ({dueLabel(task.dueAt, today).toLowerCase()}).
            </span>
          )}
        </label>
      )}
      {kind === 'handover' && (
        <label className="field">
          <span className="label">Suggest who could take it (optional)</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Leave it to {boss.name}</option>
            {R.handoverSuggestions(me, members, space).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="label">{kind === 'help' ? 'What help do you need?' : 'Why (optional)'}</span>
        <textarea rows={2} value={note} maxLength={R.REQUEST_NOTE_LIMIT} onChange={(e) => setNote(e.target.value)} />
      </label>
      <span className="hint">
        {boss.name} gets an alert, and you get one with the answer. Anyone above you can answer.
      </span>
      <div className="buttonRow">
        <button type="button" className="button small" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : `Send to ${boss.name}`}
        </button>
        <button type="button" className="button small quiet" onClick={() => setKind(null)}>
          Cancel
        </button>
      </div>
      {error && <p className="errorText">{error}</p>}
    </div>
  );
}

/** Inside a task: its requests, newest first, and the owner's ask buttons. */
export function TaskRequests({ task }: { task: Task }) {
  const { snapshot } = useEdit();
  const list = snapshot.requests.filter((r) => r.taskId === task.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const isOwner = task.ownerMemberId === snapshot.me.id && task.status !== 'done';
  if (list.length === 0 && !isOwner) return null;
  return (
    <section className="taskRequests" aria-label="Requests">
      {isOwner && <AskButtons task={task} />}
      {list.map((r) => (
        <RequestCard key={r.id} request={r} />
      ))}
    </section>
  );
}

/** Top of My day: requests waiting for this person's answer, and their own. */
export function RequestsInbox() {
  const { snapshot } = useEdit();
  const waiting = R.waitingForMe(snapshot);
  const mine = R.myRequests(snapshot);
  if (waiting.length === 0 && mine.length === 0) return null;
  return (
    <>
      {waiting.length > 0 && (
        <section className="panel requestsPanel" aria-labelledby="req-waiting">
          <div className="panelHead">
            <h2 id="req-waiting">Waiting for your answer</h2>
            <span className="label">
              {waiting.length} {waiting.length === 1 ? 'request' : 'requests'}
            </span>
          </div>
          <div className="requestGrid">
            {waiting.map((r) => (
              <RequestCard key={r.id} request={r} showTask />
            ))}
          </div>
        </section>
      )}
      {mine.length > 0 && (
        <section className="panel requestsPanel" aria-labelledby="req-mine">
          <div className="panelHead">
            <h2 id="req-mine">Your requests</h2>
            <span className="label">
              {mine.length} {mine.length === 1 ? 'request' : 'requests'}
            </span>
          </div>
          <div className="requestGrid">
            {mine.map((r) => (
              <RequestCard key={r.id} request={r} showTask />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
