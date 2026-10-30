'use client';

import { useMemo } from 'react';
import type { NodeSummary } from '@/lib/health';
import { layoutTree, ROOT_ID, routeDependency } from '@/lib/layout';
import type { Health, NodeDependency, TreeNode } from '@/lib/types';
import { HEALTH_LABEL, StatusMark } from './StatusMark';

interface Props {
  title: string;
  nodes: TreeNode[];
  summaries: Map<string, NodeSummary>;
  deps: NodeDependency[];
  rootHealth: Health;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const HEALTHS: Health[] = ['ok', 'risk', 'blocked'];

export function TreeMap({ title, nodes, summaries, deps, rootHealth, selectedId, onSelect }: Props) {
  const layout = useMemo(() => layoutTree(nodes), [nodes]);

  const arrows = useMemo(() => {
    const out: { id: string; d: string; health: Health }[] = [];
    for (const dep of deps) {
      const blocker = layout.byId.get(dep.waitsOnNodeId);
      const waiter = layout.byId.get(dep.nodeId);
      if (!blocker || !waiter) continue;
      out.push({
        id: dep.id,
        d: routeDependency(blocker, waiter),
        health: summaries.get(dep.waitsOnNodeId)?.health ?? 'ok',
      });
    }
    return out;
  }, [deps, layout, summaries]);

  return (
    <div className="treeScroll">
      <div className="treeCanvas" style={{ width: layout.width, height: layout.height }}>
        <svg className="treeLines" width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            {HEALTHS.map((h) => (
              <marker
                key={h}
                id={`arrow-${h}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="8"
                markerHeight="8"
                orient="auto"
              >
                <path d="M0 0 L10 5 L0 10 z" className={`arrowFill ${h}`} />
              </marker>
            ))}
          </defs>
          {layout.segments.map((s, i) => (
            <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} className="connector" />
          ))}
          {arrows.map((a) => (
            <path key={a.id} d={a.d} className={`dep ${a.health}`} markerEnd={`url(#arrow-${a.health})`} />
          ))}
        </svg>

        <div
          className="node root"
          style={{ left: layout.root.x, top: layout.root.y, width: layout.root.w, height: layout.root.h }}
          data-id={ROOT_ID}
        >
          <div className="rootName">{title}</div>
          <div className={`rootStatus ${rootHealth}`}>
            <span className="shape" aria-hidden="true" />
            {HEALTH_LABEL[rootHealth]}: worst of {layout.boxes.filter((b) => b.kind === 'team').length} teams
          </div>
        </div>

        {layout.boxes.map((box) => {
          const node = nodes.find((n) => n.id === box.id);
          const summary = summaries.get(box.id);
          if (!node || !summary) return null;
          const selected = box.id === selectedId;
          const pct = summary.total === 0 ? 0 : Math.round((100 * summary.done) / summary.total);
          return (
            <button
              key={box.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(box.id)}
              className={`node ${box.kind} ${summary.health}${selected ? ' selected' : ''}`}
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            >
              <span className="nodeName">{node.name}</span>
              <StatusMark health={summary.health} />
              {box.kind === 'team' && (
                <>
                  <span className="nodeCount">
                    {summary.done} of {summary.total} done
                  </span>
                  <span className="bar" aria-hidden="true">
                    <span className={`barFill ${summary.health}`} style={{ width: `${pct}%` }} />
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
