'use client';

import { useState } from 'react';
import type { NodeSummary } from '@/lib/health';
import { flattenBranch, indexTree } from '@/lib/tree';
import type { TreeNode } from '@/lib/types';
import { Icon } from './Icon';
import { HEALTH_LABEL, Shape, StatusMark } from './StatusMark';
import { Ticks } from './Ticks';

interface Props {
  nodes: TreeNode[];
  summaries: Map<string, NodeSummary>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** The tree as a collapsible list, for narrow screens. Teams with trouble start open. */
export function Outline({ nodes, summaries, selectedId, onSelect }: Props) {
  const { roots } = indexTree(nodes);
  const nameOf = new Map(nodes.map((n) => [n.id, n.name]));
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(roots.filter((r) => summaries.get(r.id)?.health === 'blocked').map((r) => r.id)),
  );

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="outlineList">
      {roots.map((team) => {
        const s = summaries.get(team.id);
        if (!s) return null;
        const isOpen = open.has(team.id);
        const rows = isOpen ? flattenBranch(nodes, team.id) : [];
        return (
          <div key={team.id} className={`outlineTeam ${s.health}`}>
            <button
              type="button"
              className={`outlineHead${team.id === selectedId ? ' selected' : ''}`}
              aria-expanded={isOpen}
              onClick={() => {
                toggle(team.id);
                onSelect(team.id);
              }}
            >
              <span className="chev">
                <Icon name={isOpen ? 'chevD' : 'chevR'} size={18} />
              </span>
              <span className="outlineName">{team.name}</span>
              <StatusMark health={s.health} />
              <span className="frac mono" aria-label={`${s.done} of ${s.total} tasks done`}>
                {s.done}/{s.total}
              </span>
              <Ticks mix={s.mix} max={40} />
            </button>
            {rows.length > 0 && (
              <div className="outlineKids">
                {rows.map(({ node, depth }) => {
                  const cs = summaries.get(node.id);
                  if (!cs) return null;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      className={`outlineRow${node.id === selectedId ? ' selected' : ''}`}
                      style={{ marginLeft: 8 + (depth - 1) * 14, width: `calc(100% - ${8 + (depth - 1) * 14}px)` }}
                      onClick={() => onSelect(node.id)}
                    >
                      <Shape health={cs.health} />
                      <span className="outlineRowName">
                        {node.name}
                        <span className="sr-only">, {HEALTH_LABEL[cs.health]}</span>
                      </span>
                      <span className="frac mono" aria-label={`${cs.done} of ${cs.total} tasks done`}>
                        {cs.done}/{cs.total}
                      </span>
                      {cs.waitingOn.length > 0 && (
                        <span className="outlineWaits">
                          <Icon name="arrowR" size={13} />
                          Waits on {cs.waitingOn.map((id) => nameOf.get(id) ?? 'another team').join(', ')}
                        </span>
                      )}
                      <Ticks mix={cs.mix} small max={40} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
