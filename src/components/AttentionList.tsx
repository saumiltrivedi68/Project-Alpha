'use client';

import type { AttentionItem } from '@/lib/health';
import { dueLabel } from '@/lib/format';
import type { Member, TreeNode } from '@/lib/types';
import { StatusMark } from './StatusMark';

interface Props {
  items: AttentionItem[];
  nodes: TreeNode[];
  members: Member[];
  today: string;
  onSelect: (nodeId: string) => void;
}

/** Blocked and at-risk tasks, closest deadline first. */
export function AttentionList({ items, nodes, members, today, onSelect }: Props) {
  const nodeName = new Map(nodes.map((n) => [n.id, n.name]));
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const shown = items.slice(0, 6);

  return (
    <section className="attention" aria-labelledby="attention-title">
      <div className="attentionHead">
        <h2 id="attention-title">Needs attention first</h2>
        <span className="muted">Ranked by how close the deadline is</span>
      </div>
      {shown.length === 0 ? (
        <p className="muted pad">Nothing is blocked or at risk right now.</p>
      ) : (
        <ul>
          {shown.map(({ task, health }) => (
            <li key={task.id}>
              <button type="button" className="attentionRow" onClick={() => onSelect(task.nodeId)}>
                <span className="attentionStatus">
                  <StatusMark health={health} />
                </span>
                <span className="attentionMain">
                  <span className="attentionTitle">{task.title}</span>
                  <span className="muted">
                    {[
                      nodeName.get(task.nodeId) ?? 'Unknown',
                      task.ownerMemberId ? memberName.get(task.ownerMemberId) : null,
                      task.blockedReason,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className={`attentionDue${task.dueAt && dueLabel(task.dueAt, today).startsWith('Overdue') ? ' late' : ''}`}>
                  {dueLabel(task.dueAt, today)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
