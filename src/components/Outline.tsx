'use client';

import { useState } from 'react';
import type { NodeSummary } from '@/lib/health';
import { flattenBranch, indexTree } from '@/lib/tree';
import type { TreeNode } from '@/lib/types';
import { StatusMark } from './StatusMark';

interface Props {
  nodes: TreeNode[];
  summaries: Map<string, NodeSummary>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** The tree as a collapsible list, for narrow screens. */
export function Outline({ nodes, summaries, selectedId, onSelect }: Props) {
  const { roots } = indexTree(nodes);
  const nameOf = new Map(nodes.map((n) => [n.id, n.name]));
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(roots.filter((r) => summaries.get(r.id)?.health !== 'ok').map((r) => r.id)),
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
              <span className="chev" aria-hidden="true">
                {isOpen ? '▾' : '▸'}
              </span>
              <span className="outlineName">{team.name}</span>
              <StatusMark health={s.health} />
              <span className="outlineCount">
                {s.done}/{s.total}
              </span>
            </button>
            {rows.map(({ node, depth }) => {
              const cs = summaries.get(node.id);
              if (!cs) return null;
              return (
                <button
                  key={node.id}
                  type="button"
                  className={`outlineRow${node.id === selectedId ? ' selected' : ''}`}
                  style={{ paddingLeft: 40 + (depth - 1) * 16 }}
                  onClick={() => onSelect(node.id)}
                >
                  <span className="outlineRowMain">
                    <span className="outlineRowName">{node.name}</span>
                    {cs.waitingOn.length > 0 && (
                      <span className="outlineWaits">
                        Waits on {cs.waitingOn.map((id) => nameOf.get(id) ?? 'another team').join(', ')}
                      </span>
                    )}
                  </span>
                  <StatusMark health={cs.health} />
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
