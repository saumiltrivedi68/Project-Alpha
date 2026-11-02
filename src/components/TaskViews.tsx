'use client';

import { useState } from 'react';
import { dueLabel, dueShort } from '@/lib/format';
import { canCreateTask } from '@/lib/permissions';
import type { Task, TaskStatus } from '@/lib/types';
import { DAY_GROUP_LABEL, myDay, openBoard, taskExtras } from '@/lib/views';
import { useEdit } from './edit/EditContext';
import { nodePath } from './edit/labels';
import { Icon } from './Icon';
import { RequestsInbox } from './requests/Requests';

const STATE: Record<TaskStatus, string> = { todo: 'To do', doing: 'Doing', done: 'Done', blocked: 'Blocked' };

/** Checklist progress and file count, shown only when there is something to show. */
export function TaskExtras({ taskId }: { taskId: string }) {
  const { snapshot } = useEdit();
  const x = taskExtras(snapshot, taskId);
  if (x.items === 0 && x.files === 0) return null;
  return (
    <span className="extras">
      {x.items > 0 && (
        <span aria-label={`${x.checked} of ${x.items} checklist items done`}>
          <Icon name="list" size={13} />
          {x.checked}/{x.items}
        </span>
      )}
      {x.files > 0 && (
        <span aria-label={`${x.files} ${x.files === 1 ? 'file' : 'files'}`}>
          <Icon name="clip" size={13} />
          {x.files}
        </span>
      )}
    </span>
  );
}

function Row({ task, action }: { task: Task; action?: React.ReactNode }) {
  const { snapshot, nodes, open } = useEdit();
  const team = nodePath(nodes, task.nodeId) || 'Another team';
  const late = task.status !== 'done' && task.dueAt !== null && dueLabel(task.dueAt, snapshot.today).startsWith('Overdue');
  return (
    <li className="viewRow">
      <button type="button" className="viewRowMain" onClick={() => open({ kind: 'task', taskId: task.id })}>
        <span className={`taskState ${task.status}`}>{STATE[task.status]}</span>
        <span className="viewTitle">
          {task.title}
          <span className="viewMeta">
            {team}
            {task.status === 'blocked' && task.blockedReason ? <span className="errorText"> · {task.blockedReason}</span> : null}
          </span>
        </span>
        <span className="extrasCell">
          <TaskExtras taskId={task.id} />
        </span>
        <span className={`due${late ? ' late' : ''}`} aria-label={dueLabel(task.dueAt, snapshot.today)}>
          {dueShort(task.dueAt, snapshot.today)}
        </span>
      </button>
      {action}
    </li>
  );
}

/** Only my tasks, soonest first. */
export function MyDay({ tasks, onBoard }: { tasks: Task[]; onBoard: () => void }) {
  const { snapshot } = useEdit();
  const groups = myDay(tasks, snapshot.me.id, snapshot.today);
  const count = groups.reduce((n, g) => n + g.tasks.length, 0);
  if (count === 0) {
    return (
      <div className="viewList">
      <RequestsInbox />
      <section className="empty">
        <h3>Nothing on your plate</h3>
        <p>Tasks given to you, or that you claim, show up here with the most urgent first. The open board has work nobody has taken yet.</p>
        <div className="buttonRow" style={{ marginTop: 14 }}>
          <button type="button" className="button" onClick={onBoard}>
            <Icon name="board" size={18} />
            See the open board
          </button>
        </div>
      </section>
      </div>
    );
  }
  return (
    <div className="viewList">
      <RequestsInbox />
      {groups.map((g) => (
        <section key={g.group} className="panel" aria-labelledby={`group-${g.group}`}>
          <div className="panelHead">
            <h2 id={`group-${g.group}`} className={g.group === 'overdue' ? 'errorText' : undefined}>
              {DAY_GROUP_LABEL[g.group]}
            </h2>
            <span className="label">
              {g.tasks.length} {g.tasks.length === 1 ? 'task' : 'tasks'}
            </span>
          </div>
          <ul>
            {g.tasks.map((t) => (
              <Row key={t.id} task={t} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Work nobody owns yet; anyone in the space can claim it. */
export function OpenBoard({ tasks }: { tasks: Task[] }) {
  const { snapshot, nodes, editor, open, notify } = useEdit();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const board = openBoard(tasks);
  const canPost = canCreateTask(snapshot.me, null, snapshot.members, snapshot.space) && nodes.length > 0;

  async function claim(task: Task) {
    setBusy(task.id);
    setError(null);
    const result = await editor.claimTask(task.id);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    notify(`“${task.title}” is yours now`);
  }

  return (
    <div className="viewList">
      <div className="viewIntro">
        <p className="muted">Small jobs nobody owns yet. Claim one and it moves to My day.</p>
        {canPost && (
          <button type="button" className="button small" onClick={() => open({ kind: 'addTask', nodeId: nodes[0].id, openBoard: true })}>
            <Icon name="plus" size={16} />
            Post a task
          </button>
        )}
      </div>
      {error && (
        <p className="formError" role="alert">
          {error}
        </p>
      )}
      {board.length === 0 ? (
        <section className="empty">
          <h3>The board is clear</h3>
          <p>
            {canPost
              ? 'Post small jobs here, such as proofreading a poster or labelling cables, and anyone in the space can pick them up.'
              : 'When heads post small jobs that anyone can pick up, they appear here.'}
          </p>
        </section>
      ) : (
        <section className="panel" aria-label="Open board">
          <ul>
            {board.map((t) => (
              <Row
                key={t.id}
                task={t}
                action={
                  <button type="button" className="button small claimButton" disabled={busy === t.id} onClick={() => claim(t)}>
                    {busy === t.id ? 'Claiming…' : 'Claim'}
                  </button>
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
