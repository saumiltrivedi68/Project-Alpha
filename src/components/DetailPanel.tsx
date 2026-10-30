'use client';

import { dueLabel } from '@/lib/format';
import { taskHealth, type NodeSummary } from '@/lib/health';
import { descendantIds, pathTo } from '@/lib/tree';
import type { Health, Member, NodeDependency, Task, TreeNode } from '@/lib/types';
import { StatusMark } from './StatusMark';

interface Props {
  node: TreeNode | null;
  summary: NodeSummary | null;
  nodes: TreeNode[];
  tasks: Task[];
  deps: NodeDependency[];
  members: Member[];
  today: string;
}

const RANK: Record<Health, number> = { blocked: 0, risk: 1, ok: 2 };

export function DetailPanel({ node, summary, nodes, tasks, deps, members, today }: Props) {
  if (!node || !summary) {
    return <p className="muted pad">Select a team to see what is going on inside it.</p>;
  }

  const nameOf = new Map(nodes.map((n) => [n.id, n.name]));
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const path = pathTo(nodes, node.id);
  const inBranch = new Set([node.id, ...descendantIds(nodes, node.id)]);
  const branchTasks = tasks.filter((t) => inBranch.has(t.nodeId));
  const open = branchTasks
    .filter((t) => t.status !== 'done')
    .map((t) => ({ task: t, health: taskHealth(t, today) ?? 'ok' }))
    .sort(
      (a, b) =>
        RANK[a.health] - RANK[b.health] ||
        (a.task.dueAt ?? '9999').localeCompare(b.task.dueAt ?? '9999'),
    );
  const done = branchTasks.length - open.length;

  const waitsOn = deps.filter((d) => d.nodeId === node.id);
  const waitedOnBy = deps.filter((d) => d.waitsOnNodeId === node.id);
  const head = node.headMemberId ? memberName.get(node.headMemberId) : null;

  return (
    <div className="detail">
      <div className="muted crumbs">{path.map((p) => p.name).join(' › ')}</div>
      <div className="detailTitleRow">
        <h2>{node.name}</h2>
        <StatusMark health={summary.health} />
      </div>
      {head && <div className="muted">Led by {head}</div>}

      {waitsOn.length > 0 && (
        <div className="callout">
          <div className="calloutLabel">Waiting on</div>
          <ul>
            {waitsOn.map((d) => (
              <li key={d.id}>
                <strong>{nameOf.get(d.waitsOnNodeId) ?? 'Another team'}</strong>
                {d.note ? `: ${d.note}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {waitedOnBy.length > 0 && (
        <p className="muted">
          Holding up {waitedOnBy.map((d) => nameOf.get(d.nodeId) ?? 'another team').join(', ')}.
        </p>
      )}

      <div className="stats">
        <div>
          <span className="statNum">
            {summary.done}/{summary.total}
          </span>
          <span className="muted">tasks done</span>
        </div>
        <div>
          <span className={`statNum${summary.overdue > 0 ? ' late' : ''}`}>{summary.overdue}</span>
          <span className="muted">overdue</span>
        </div>
        <div>
          <span className={`statNum${summary.blocked > 0 ? ' late' : ''}`}>{summary.blocked}</span>
          <span className="muted">blocked</span>
        </div>
      </div>

      <h3>Open tasks</h3>
      {open.length === 0 ? (
        <p className="muted">Nothing open here.{done > 0 ? ` ${done} done.` : ''}</p>
      ) : (
        <ul className="taskList">
          {open.map(({ task, health }) => (
            <li key={task.id} className="taskRow">
              <div className="taskTop">
                <span className="taskTitle">{task.title}</span>
                <StatusMark health={health} hideLabel />
              </div>
              <div className="muted">
                {task.ownerMemberId ? memberName.get(task.ownerMemberId) : 'On the open board'}
                {' · '}
                {dueLabel(task.dueAt, today)}
                {inBranch.size > 1 ? ` · ${nameOf.get(task.nodeId) ?? ''}` : ''}
              </div>
              {task.blockedReason && <div className="reason">{task.blockedReason}</div>}
            </li>
          ))}
        </ul>
      )}
      {done > 0 && open.length > 0 && <p className="muted">{done} more done.</p>}
    </div>
  );
}
