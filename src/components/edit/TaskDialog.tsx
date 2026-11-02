'use client';

import { useState, type FormEvent } from 'react';
import { dueLabel } from '@/lib/format';
import { assignableOwners, canClaim, canCreateTask, taskEditRight } from '@/lib/permissions';
import type { Task, TaskSize, TaskStatus } from '@/lib/types';
import { LIMITS, parseTaskInput, parseTaskStatusInput } from '@/lib/validate';
import { dueChoices } from '@/lib/taskList';
import { Icon } from '../Icon';
import { useEdit } from './EditContext';
import { memberOptions, nodeOptions, nodePath } from './labels';
import { FormError, Modal } from './Modal';
import { TaskParts } from './TaskParts';
import { TaskRequests } from '../requests/Requests';

const STATUSES: [TaskStatus, string][] = [
  ['todo', 'To do'],
  ['doing', 'Doing'],
  ['blocked', 'Blocked'],
  ['done', 'Done'],
];
const SIZES: TaskSize[] = ['S', 'M', 'L'];
const OPEN_BOARD = '__open';

function StatusPicker({ value, onChange }: { value: TaskStatus; onChange: (s: TaskStatus) => void }) {
  return (
    <div className="field">
      <span className="label" id="status-label">
        Status
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby="status-label">
        {STATUSES.map(([s, label]) => (
          <label key={s}>
            <input type="radio" name="status" value={s} checked={value === s} onChange={() => onChange(s)} />
            <span className={s === 'blocked' ? 'blocked' : ''}>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ReasonAndNotes({ status, task }: { status: TaskStatus; task: Task | null }) {
  return (
    <>
      {status === 'blocked' && (
        <label className="field">
          <span className="label">What is it waiting on?</span>
          <input
            name="blockedReason"
            required
            maxLength={LIMITS.reason}
            defaultValue={task?.blockedReason ?? ''}
            placeholder="e.g. waiting for the vendor to confirm numbers"
          />
          <span className="hint">The people above you see this, so they can help unblock it.</span>
        </label>
      )}
      <label className="field">
        <span className="label">Notes</span>
        <textarea name="notes" maxLength={LIMITS.notes} defaultValue={task?.notes ?? ''} placeholder="Links, contacts, what was agreed" />
      </label>
    </>
  );
}

/** The due date, with one-tap picks underneath: today, tomorrow, next Monday, the day before the event. */
function DueField({ initial, today, eventDate, isNew }: { initial: string; today: string; eventDate: string | null; isNew: boolean }) {
  const [due, setDue] = useState(initial);
  const picks = dueChoices(today, eventDate);
  return (
    <div className="field dueField">
      <label className="field">
        <span className="label">Due</span>
        <input name="dueAt" type="date" value={due} onChange={(e) => setDue(e.target.value)} min={isNew ? today : undefined} />
      </label>
      <div className="dueChips" role="group" aria-label="Quick due dates">
        {picks.map((p) => (
          <button key={p.label} type="button" className={`dueChip${due === p.iso ? ' on' : ''}`} aria-pressed={due === p.iso} onClick={() => setDue(p.iso)}>
            {p.label}
          </button>
        ))}
        {due && (
          <button type="button" className="dueChip quiet" onClick={() => setDue('')}>
            No date
          </button>
        )}
      </div>
    </div>
  );
}

/** "I'm blocked": asks why, marks the task blocked and tells the owner's boss's group in one go. */
function BlockedButton({ task, onDone }: { task: Task; onDone: () => void }) {
  const { chat, notify } = useEdit();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (task.status === 'blocked' || task.status === 'done') return null;
  if (!asking) {
    return (
      <button type="button" className="button secondary blockedButton" onClick={() => setAsking(true)}>
        <Icon name="megaphone" size={18} />
        I&apos;m blocked
      </button>
    );
  }
  async function send() {
    if (!reason.trim()) return setError('Say what the task is waiting on, so the people above you can help.');
    setBusy(true);
    const r = await chat.reportBlocked(task.id, reason);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify('Marked blocked and told your group');
    onDone();
  }
  return (
    <div className="danger blockedAsk" role="group" aria-label="I'm blocked">
      <label className="field">
        <span className="label">What is it waiting on?</span>
        <input
          autoFocus
          value={reason}
          maxLength={LIMITS.reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="e.g. waiting for the vendor to confirm numbers"
        />
      </label>
      <span className="hint">This marks the task blocked and posts the reason to your lead&apos;s group chat.</span>
      <div className="buttonRow">
        <button type="button" className="button danger" disabled={busy} onClick={send}>
          {busy ? 'Sending…' : 'Mark blocked and tell the group'}
        </button>
        <button type="button" className="button secondary" onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
      {error && <p className="errorText">{error}</p>}
    </div>
  );
}

/** Adding a task, or opening one: full editing, status only, or read-only, by the same rules the database uses. */
export function TaskDialog({
  taskId,
  nodeId,
  openBoard = false,
  onClose,
}: {
  taskId?: string;
  nodeId?: string;
  /** Start a new task on the open board. */
  openBoard?: boolean;
  onClose: () => void;
}) {
  const { snapshot, nodes, editor, notify } = useEdit();
  const { me, members, space, today } = snapshot;
  const task = taskId ? (snapshot.tasks.find((t) => t.id === taskId) ?? null) : null;
  const right = task ? taskEditRight(me, task, members) : 'full';
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (taskId && !task) {
    return (
      <Modal title="Task not found" onClose={onClose}>
        <p className="muted">This task was deleted or moved somewhere you cannot see.</p>
      </Modal>
    );
  }

  const owners = memberOptions(assignableOwners(me, members, space), me.id);
  const openBoardAllowed = canCreateTask(me, null, members, space);
  const ownerName = (id: string | null) => (id ? (members.find((m) => m.id === id)?.name ?? 'Someone') : 'Open board');
  const creatorName = task?.createdByMemberId ? (members.find((m) => m.id === task.createdByMemberId)?.name ?? 'someone') : 'someone';

  async function run(call: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const result = await call();
    setBusy(false);
    if (!result.ok) return setError(result.error ?? 'That was not saved. Please try again.');
    notify(done);
    onClose();
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (right === 'status') {
      const input = parseTaskStatusInput({ status, blockedReason: form.get('blockedReason'), notes: form.get('notes') });
      if (!input.ok) return setError(input.error);
      return run(() => editor.updateTaskStatus(task!.id, input.value), 'Task updated');
    }
    const owner = String(form.get('owner') ?? '');
    const input = parseTaskInput({
      nodeId: form.get('nodeId'),
      title: form.get('title'),
      notes: form.get('notes'),
      ownerMemberId: owner === OPEN_BOARD ? null : owner,
      openToClaim: owner === OPEN_BOARD,
      dueAt: form.get('dueAt'),
      size: form.get('size'),
      status,
      blockedReason: form.get('blockedReason'),
    });
    if (!input.ok) return setError(input.error);
    if (task) return run(() => editor.updateTask(task.id, input.value), 'Task saved');
    return run(() => editor.addTask(input.value), `Added ${input.value.title}`);
  }

  // ---------------------------------------------------------------- read-only
  if (task && right === 'none') {
    return (
      <Modal
        title={task.title}
        eyebrow={nodePath(nodes, task.nodeId) || "Another team"}
        onClose={onClose}
        footer={
          <>
            <span className="spacer" />
            <button type="button" className="button secondary" onClick={onClose}>
              Close
            </button>
            {canClaim(task) && (
              <button type="button" className="button" disabled={busy} onClick={() => run(() => editor.claimTask(task.id), 'It is yours now')}>
                {busy ? 'Claiming…' : 'Claim it'}
              </button>
            )}
          </>
        }
      >
        <div className="readOnly">
          <span>
            {ownerName(task.ownerMemberId)} · {dueLabel(task.dueAt, today)} · {STATUSES.find(([s]) => s === task.status)?.[1]}
          </span>
          {task.blockedReason && <span className="errorText">Blocked: {task.blockedReason}</span>}
          {task.notes && <span>{task.notes}</span>}
          <span className="rule">
            {canClaim(task)
              ? 'This task is on the open board. Claim it to make it yours.'
              : 'Only the owner and the people above them can change this task.'}
          </span>
        </div>
        <TaskParts task={task} />
        <FormError error={error} />
      </Modal>
    );
  }

  // ---------------------------------------------------------------- status only
  if (task && right === 'status') {
    return (
      <Modal
        title={task.title}
        eyebrow={nodePath(nodes, task.nodeId) || "Another team"}
        onClose={onClose}
        onSubmit={submit}
        footer={
          <>
            <span className="spacer" />
            <button type="button" className="button secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="readOnly">
          <span>
            Yours · {dueLabel(task.dueAt, today)} · size {task.size}
          </span>
          <span className="rule">
            {creatorName} gave you this task, so you can change its status and notes. For more time or a new owner, use the ask
            buttons further down.
          </span>
        </div>
        <BlockedButton task={task} onDone={onClose} />
        <StatusPicker value={status} onChange={setStatus} />
        <ReasonAndNotes status={status} task={task} />
        <TaskRequests task={task} />
        <TaskParts task={task} />
        <FormError error={error} />
      </Modal>
    );
  }

  // ---------------------------------------------------------------- full
  const startNode = task?.nodeId ?? nodeId ?? nodes[0]?.id ?? '';
  const startOwner = task
    ? task.openToClaim
      ? OPEN_BOARD
      : (task.ownerMemberId ?? '')
    : openBoard && openBoardAllowed
      ? OPEN_BOARD
      : owners.some((o) => o.id === me.id)
        ? me.id
        : '';
  const ownerChoices = task?.ownerMemberId && !owners.some((o) => o.id === task.ownerMemberId)
    ? [{ id: task.ownerMemberId, label: ownerName(task.ownerMemberId) }, ...owners]
    : owners;

  return (
    <Modal
      title={task ? 'Edit task' : 'Add a task'}
      eyebrow={nodePath(nodes, startNode)}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {task && !confirmDelete && (
            <button type="button" className="button quiet" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" size={18} />
              Delete
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Saving…' : task ? 'Save' : 'Add task'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="label">Task</span>
        <input name="title" required maxLength={LIMITS.title} defaultValue={task?.title ?? ''} autoFocus={!task} data-autofocus={!task || undefined} placeholder="Book the generator for Pronite 1" />
      </label>
      <div className="fieldRow">
        <label className="field">
          <span className="label">Team</span>
          <select name="nodeId" defaultValue={startNode}>
            {nodeOptions(nodes).map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Owner</span>
          <select name="owner" defaultValue={startOwner}>
            {!startOwner && <option value="">Pick someone…</option>}
            {ownerChoices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
            {openBoardAllowed && <option value={OPEN_BOARD}>Open board · anyone can claim it</option>}
          </select>
        </label>
      </div>
      <div className="fieldRow">
        <DueField initial={task?.dueAt ?? ''} today={today} eventDate={space.eventDate} isNew={!task} />
        <div className="field">
          <span className="label" id="size-label">
            Size
          </span>
          <div className="segmented" role="radiogroup" aria-labelledby="size-label">
            {SIZES.map((s) => (
              <label key={s}>
                <input type="radio" name="size" value={s} defaultChecked={(task?.size ?? 'M') === s} />
                <span>{s}</span>
              </label>
            ))}
          </div>
          <span className="hint">S takes hours, M a few days, L a week or more.</span>
        </div>
      </div>
      {task && <BlockedButton task={task} onDone={onClose} />}
      <StatusPicker value={status} onChange={setStatus} />
      <ReasonAndNotes status={status} task={task} />
      {task && <TaskRequests task={task} />}
      {task ? <TaskParts task={task} /> : <p className="hint muted">Add a checklist and files once the task is saved.</p>}
      {task && (
        <p className="hint muted">
          You can change everything here because {task.createdByMemberId === me.id ? 'you created this task' : 'you are above its owner'}.
        </p>
      )}
      {confirmDelete && task && (
        <div className="danger" role="group" aria-label="Confirm delete">
          <b>Delete “{task.title}”?</b>
          <span>This cannot be undone.</span>
          <div className="buttonRow">
            <button type="button" className="button danger" disabled={busy} onClick={() => run(() => editor.deleteTask(task.id), 'Task deleted')}>
              {busy ? 'Deleting…' : 'Delete for good'}
            </button>
            <button type="button" className="button secondary" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      <FormError error={error} />
    </Modal>
  );
}
