'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { demoSnapshot } from '@/lib/demo';
import { countdownLabel } from '@/lib/format';
import { rollUp } from '@/lib/health';
import { layoutTree } from '@/lib/layout';
import { indexTree } from '@/lib/tree';
import type { Health } from '@/lib/types';
import { Outline } from '../Outline';
import { Shape } from '../StatusMark';
import { TreeMap } from '../TreeMap';

const noop = () => {};

/**
 * The real tree map, drawn from the sample data and scaled to fit, so the
 * front page shows the product itself rather than a picture of it. It is inert:
 * the demo is one click away for anyone who wants to try it.
 */
export function HeroPreview({ today }: { today: string }) {
  const s = useMemo(() => demoSnapshot(today), [today]);
  const summaries = useMemo(() => rollUp(s.nodes, s.tasks, s.deps, today), [s, today]);
  const memberName = useMemo(() => new Map(s.members.map((m) => [m.id, m.name])), [s]);
  const layout = useMemo(() => layoutTree(s.nodes, s.deps.length), [s]);
  const counts = useMemo(() => {
    const c: Record<Health, number> = { ok: 0, risk: 0, blocked: 0 };
    for (const r of indexTree(s.nodes).roots) c[summaries.get(r.id)?.health ?? 'ok'] += 1;
    return c;
  }, [s, summaries]);
  const done = s.tasks.filter((t) => t.status === 'done').length;

  // Scale the canvas down to the frame's width; never up.
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setK(Math.min(1, el.clientWidth / layout.width));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout.width]);

  return (
    <figure className="heroShot" aria-label="The Sangam tree map, with sample data from Antaragni">
      <div className="heroBar" aria-hidden="true">
        <span className="logo">S</span>
        <b>{s.space.name}</b>
        <span>Tree map</span>
        <span className="heroCount">{countdownLabel(s.space.eventDate, today)?.replace('T-', 'T−')}</span>
      </div>
      <div className="heroBody" inert>
        <div className="summary">
          <div className="sumDone">
            <span>
              <b>{done}</b> of <span className="mono">{s.tasks.length}</span> tasks done
            </span>
            <span className="progress" aria-hidden="true">
              <i style={{ width: `${Math.round((100 * done) / s.tasks.length)}%` }} />
            </span>
          </div>
          <ul className="sumCounts">
            <li className="count blocked">
              <Shape health="blocked" />
              <b>{counts.blocked}</b> blocked
            </li>
            <li className="count risk">
              <Shape health="risk" />
              <b>{counts.risk}</b> at risk
            </li>
            <li className="count ok">
              <Shape health="ok" />
              <b>{counts.ok}</b> on track
            </li>
          </ul>
        </div>
        <div className="heroTree" ref={box} style={{ height: layout.height * k }}>
          <div style={{ width: layout.width, transform: `scale(${k})`, transformOrigin: 'top left' }}>
            <TreeMap nodes={s.nodes} summaries={summaries} deps={s.deps} memberName={memberName} selectedId="sync" onSelect={noop} />
          </div>
        </div>
        <div className="heroOutline">
          <Outline nodes={s.nodes.filter((n) => ['mkt', 'show', 'pr'].includes(n.id) || ['mkt', 'show'].includes(n.parentId ?? ''))} summaries={summaries} selectedId={null} onSelect={noop} />
        </div>
      </div>
      <figcaption className="sr-only">
        {`Six Antaragni teams with their sub-teams: ${counts.blocked} blocked, ${counts.risk} at risk and ${counts.ok} on track.`}
      </figcaption>
    </figure>
  );
}
