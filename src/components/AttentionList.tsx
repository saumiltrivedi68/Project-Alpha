'use client';

import { dueLabel, dueShort } from '@/lib/format';
import type { AttentionItem } from '@/lib/health';
import type { Member, TreeNode } from '@/lib/types';
import { StatusMark } from './StatusMark';

interface Props {
  items: AttentionItem[];
  nodes: TreeNode[];
  members: Member[];
  today: string;
  onSelect: (nodeId: string) => void;
}

const SHOWN = 6;

/** Blocked and at-risk tasks, closest deadline first. A table on a laptop, stacked rows on a phone. */
export function AttentionList({ items, nodes, members, today, onSelect }: Props) {
  const nodeName = new Map(nodes.map((n) => [n.id, n.name]));
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const shown = items.slice(0, SHOWN);

  return (
    <section className="panel" aria-labelledby="attention-title">
      <div className="panelHead">
        <h2 id="attention-title">Needs attention</h2>
        <span className="label">
          {items.length} {items.length === 1 ? 'task' : 'tasks'} · soonest first
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="queueMore">Nothing is blocked or at risk right now.</p>
      ) : (
        <>
          <div className="queueHeadRow" aria-hidden="true">
            <span>Status</span>
            <span>Task</span>
            <span>Team</span>
            <span>Owner</span>
            <span style={{ textAlign: 'right' }}>Due</span>
          </div>
          <ul>
            {shown.map(({ task, health }) => {
              const team = nodeName.get(task.nodeId) ?? 'Unknown team';
              const owner = task.ownerMemberId ? (memberName.get(task.ownerMemberId) ?? 'Someone') : 'Open board';
              const late = task.dueAt !== null && dueLabel(task.dueAt, today).startsWith('Overdue');
              return (
                <li key={task.id}>
                  <button type="button" className={`queueRow ${health}`} onClick={() => onSelect(task.nodeId)}>
                    <span className="status">
                      <StatusMark health={health} />
                    </span>
                    <span className="title">
                      {task.title}
                      {task.blockedReason && <span className="why"> · {task.blockedReason}</span>}
                    </span>
                    <span className="team">{team}</span>
                    <span className="owner">{owner}</span>
                    <span className={`due${late ? ' late' : ''}`} aria-label={dueLabel(task.dueAt, today)}>
                      {dueShort(task.dueAt, today)}
                    </span>
                    <span className="subline">
                      <StatusMark health={health} />
                      <span>
                        {[team, owner, task.blockedReason].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {items.length > SHOWN && <p className="queueMore">{items.length - SHOWN} more below these.</p>}
        </>
      )}
    </section>
  );
}
