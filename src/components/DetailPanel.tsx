'use client';

import { dueLabel, dueShort } from '@/lib/format';
import { assignableOwners, canChangeNode, canClaim, canCreateTask, canEditNode } from '@/lib/permissions';
import { taskHealth, type NodeSummary } from '@/lib/health';
import { descendantIds, pathTo } from '@/lib/tree';
import type { Health, Member, NodeDependency, Task, TaskStatus, TreeNode } from '@/lib/types';
import { useEdit } from './edit/EditContext';
import { Icon } from './Icon';
import { TaskExtras } from './TaskViews';
import { Shape, StatusMark } from './StatusMark';

interface Props {
  spaceName: string;
  node: TreeNode | null;
  summary: NodeSummary | null;
  nodes: TreeNode[];
  tasks: Task[];
  deps: NodeDependency[];
  members: Member[];
  today: string;
  /** Shown as a close button in the header. */
  onClose?: () => void;
}

const RANK: Record<Health, number> = { blocked: 0, risk: 1, ok: 2 };
const STATE: Record<TaskStatus, string> = { todo: 'To do', doing: 'Doing', done: 'Done', blocked: 'Blocked' };

export function DetailPanel({ spaceName, node, summary, nodes, tasks, deps, members, today, onClose }: Props) {
  const { snapshot, open: openDialog } = useEdit();
  if (!node || !summary) {
    return <p className="detailEmpty">Pick a team on the tree to see its tasks, who leads it and what it waits on.</p>;
  }

  const nameOf = new Map(nodes.map((n) => [n.id, n.name]));
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const above = pathTo(nodes, node.id).slice(0, -1);
  const inBranch = new Set([node.id, ...descendantIds(nodes, node.id)]);
  const branchTasks = tasks.filter((t) => inBranch.has(t.nodeId));
  const people = members.filter((m) => m.nodeId && inBranch.has(m.nodeId)).length;
  const open = branchTasks
    .filter((t) => t.status !== 'done')
    .map((t) => ({ task: t, health: taskHealth(t, today) ?? 'ok' }))
    .sort((a, b) => RANK[a.health] - RANK[b.health] || (a.task.dueAt ?? '9999').localeCompare(b.task.dueAt ?? '9999'));
  const done = branchTasks.filter((t) => t.status === 'done').sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));

  const waitsOn = deps.filter((d) => d.nodeId === node.id);
  const waitedOnBy = deps.filter((d) => d.waitsOnNodeId === node.id);
  const head = node.headMemberId ? memberName.get(node.headMemberId) : null;
  const me = snapshot.me;
  const canAddTask = assignableOwners(me, members, snapshot.space).length > 0 || canCreateTask(me, null, members, snapshot.space);
  const canAddChild = canEditNode(me, node.id, nodes);
  const canEdit = canChangeNode(me, node, nodes) || canAddChild;

  const row = (task: Task) => {
    const late = task.status !== 'done' && task.dueAt !== null && dueLabel(task.dueAt, today).startsWith('Overdue');
    const meta = [
      task.ownerMemberId ? memberName.get(task.ownerMemberId) : 'Open board',
      inBranch.size > 1 ? nameOf.get(task.nodeId) : null,
    ].filter(Boolean);
    return (
      <li key={task.id} className={`${task.status} clickable`}>
        <button type="button" onClick={() => openDialog({ kind: 'task', taskId: task.id })}>
          <span className={`taskState ${task.status}`}>{STATE[task.status]}</span>
          <span className="taskTitle">{task.title}</span>
          <span className={`due${late ? ' late' : ''}`} aria-label={task.status === 'done' ? 'Done' : dueLabel(task.dueAt, today)}>
            {task.status === 'done' ? '' : dueShort(task.dueAt, today)}
          </span>
          <span className="taskMeta">{meta.join(' · ')}</span>
          {task.blockedReason && task.status === 'blocked' && <span className="taskReason">{task.blockedReason}</span>}
          <TaskExtras taskId={task.id} />
          {canClaim(task) && <span className="claim">On the open board · claim it</span>}
        </button>
      </li>
    );
  };

  return (
    <div>
      <div className="detailHead">
        <div className="crumbs">
          <span>{[spaceName, ...above.map((p) => p.name)].join(' / ')}</span>
          {onClose && (
            <button type="button" className="iconButton" onClick={onClose} aria-label="Close details" title="Close (Esc)">
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
        <h2 tabIndex={-1}>{node.name}</h2>
        <div className="detailWho">
          <StatusMark health={summary.health} />
          <span>
            {head ? `Led by ${head}` : 'No head yet'} · {people} {people === 1 ? 'person' : 'people'}
          </span>
        </div>
      </div>

      {(canAddTask || canAddChild || canEdit) && (
        <div className="actions">
          {canAddTask && (
            <button type="button" className="button small" onClick={() => openDialog({ kind: 'addTask', nodeId: node.id })}>
              <Icon name="plus" size={16} />
              Add task
            </button>
          )}
          {canAddChild && (
            <button type="button" className="button small secondary" onClick={() => openDialog({ kind: 'addNode', parentId: node.id })}>
              <Icon name="plus" size={16} />
              Sub-team
            </button>
          )}
          {canEdit && (
            <button type="button" className="button small secondary" onClick={() => openDialog({ kind: 'editNode', nodeId: node.id })}>
              <Icon name="edit" size={16} />
              Edit team
            </button>
          )}
        </div>
      )}

      <div className="kpis">
        <div>
          <b className="mono">
            {summary.done}/{summary.total}
          </b>
          <span>done</span>
        </div>
        <div className={summary.overdue > 0 ? 'late' : ''}>
          <b className="mono">{summary.overdue}</b>
          <span>overdue</span>
        </div>
        <div className={summary.blocked > 0 ? 'late' : ''}>
          <b className="mono">{summary.blocked}</b>
          <span>blocked</span>
        </div>
      </div>

      {waitsOn.map((d) => (
        <p key={d.id} className="waitLine waits">
          <Shape health="risk" />
          <span>
            Waits on <strong>{nameOf.get(d.waitsOnNodeId) ?? 'another team'}</strong>
            {d.note ? `: ${d.note}` : ''}
          </span>
        </p>
      ))}
      {waitedOnBy.length > 0 && (
        <p className="waitLine holds">
          Holding up {waitedOnBy.map((d) => nameOf.get(d.nodeId) ?? 'another team').join(', ')}.
        </p>
      )}

      {open.length === 0 && done.length === 0 ? (
        <p className="detailEmpty">No tasks here yet.</p>
      ) : (
        <>
          <h3 className="label listLabel">Open · {open.length}</h3>
          {open.length === 0 ? (
            <p className="detailEmpty">Nothing open. Everything here is done.</p>
          ) : (
            <ul className="taskList">{open.map(({ task }) => row(task))}</ul>
          )}
          {done.length > 0 && (
            <>
              <h3 className="label listLabel">Done · {done.length}</h3>
              <ul className="taskList">{done.map(row)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
