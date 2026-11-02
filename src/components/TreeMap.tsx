'use client';

import { useMemo } from 'react';
import type { NodeSummary } from '@/lib/health';
import { columnX, layoutTree, routeDependency } from '@/lib/layout';
import type { Health, NodeDependency, TreeNode } from '@/lib/types';
import { HEALTH_LABEL, Shape, StatusMark } from './StatusMark';
import { Ticks } from './Ticks';

interface Props {
  nodes: TreeNode[];
  summaries: Map<string, NodeSummary>;
  deps: NodeDependency[];
  memberName: Map<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const HEALTHS: Health[] = ['ok', 'risk', 'blocked'];

export function TreeMap({ nodes, summaries, deps, memberName, selectedId, onSelect }: Props) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const layout = useMemo(() => layoutTree(nodes, deps.length), [nodes, deps.length]);

  const arrows = useMemo(
    () =>
      deps.flatMap((dep, i) => {
        const blocker = layout.byId.get(dep.waitsOnNodeId);
        const waiter = layout.byId.get(dep.nodeId);
        if (!blocker || !waiter) return [];
        const lane = layout.lanes[i];
        return [
          {
            id: dep.id,
            d: routeDependency(blocker, waiter, lane),
            health: summaries.get(dep.waitsOnNodeId)?.health ?? 'ok',
            label: `${byId.get(dep.nodeId)?.name ?? ''} waits on ${byId.get(dep.waitsOnNodeId)?.name ?? ''}`,
            labelX: Math.min(columnX(blocker.col), columnX(waiter.col)) + 4,
            labelY: lane + 13,
          },
        ];
      }),
    [deps, layout, summaries, byId],
  );

  return (
    <div className="treeScroll">
      <div className="treeCanvas" style={{ width: layout.width, height: layout.height }}>
        <svg className="treeLines" width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            {HEALTHS.map((h) => (
              <marker key={h} id={`arrow-${h}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" className={`arrowFill ${h}`} />
              </marker>
            ))}
          </defs>
          {layout.segments.map((s, i) => (
            <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} className="connector" />
          ))}
          {arrows.map((a) => (
            <g key={a.id}>
              <path d={a.d} className={`dep ${a.health}`} markerEnd={`url(#arrow-${a.health})`} />
              <text x={a.labelX} y={a.labelY} className="laneLabel">
                {a.label}
              </text>
            </g>
          ))}
        </svg>

        {layout.boxes.map((box) => {
          const node = byId.get(box.id);
          const s = summaries.get(box.id);
          if (!node || !s) return null;
          const selected = box.id === selectedId;
          const style = { left: box.x, top: box.y, width: box.w, height: box.h };
          const fraction = `${s.done} of ${s.total} tasks done`;
          if (box.kind === 'team') {
            const head = node.headMemberId ? memberName.get(node.headMemberId) : null;
            return (
              <button
                key={box.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(box.id)}
                className={`node team ${s.health}${selected ? ' selected' : ''}`}
                style={style}
              >
                <span className="nodeName">{node.name}</span>
                <span className="nodeHead">{head ?? 'No head yet'}</span>
                <span className="nodeRow">
                  <StatusMark health={s.health} />
                  <span className="frac mono" aria-label={fraction}>
                    {s.done}/{s.total}
                  </span>
                </span>
                <Ticks mix={s.mix} max={Math.floor((box.w - 24) / 9) * 2} />
              </button>
            );
          }
          return (
            <button
              key={box.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(box.id)}
              className={`node child ${s.health}${selected ? ' selected' : ''}`}
              style={style}
            >
              <span className="kidTop">
                <Shape health={s.health} />
                <span className="nodeName">
                  {node.name}
                  <span className="sr-only">, {HEALTH_LABEL[s.health]}</span>
                </span>
              </span>
              <span className="kidBottom">
                <Ticks mix={s.mix} small max={Math.floor((box.w - 60) / 7)} />
                <span className="frac mono" aria-label={fraction}>
                  {s.done}/{s.total}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
