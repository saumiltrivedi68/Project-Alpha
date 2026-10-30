'use client';

import { useMemo, useRef, useState } from 'react';
import { countdownLabel } from '@/lib/format';
import { needsAttention, rollUp, worst } from '@/lib/health';
import { visibleNodeIds } from '@/lib/permissions';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { indexTree } from '@/lib/tree';
import type { Health } from '@/lib/types';
import { AttentionList } from './AttentionList';
import { DetailPanel } from './DetailPanel';
import { InviteBox } from './InviteBox';
import { Outline } from './Outline';
import { StatusMark } from './StatusMark';
import { TreeMap } from './TreeMap';

export function SpaceView({ snapshot }: { snapshot: SpaceSnapshot }) {
  const { space, me, members, today } = snapshot;

  // Show only what this person is allowed to see.
  const visible = useMemo(() => visibleNodeIds(me, space, snapshot.nodes), [me, space, snapshot.nodes]);
  const nodes = useMemo(() => snapshot.nodes.filter((n) => visible.has(n.id)), [snapshot.nodes, visible]);
  const tasks = useMemo(() => snapshot.tasks.filter((t) => visible.has(t.nodeId)), [snapshot.tasks, visible]);
  const deps = useMemo(
    () => snapshot.deps.filter((d) => visible.has(d.nodeId) && visible.has(d.waitsOnNodeId)),
    [snapshot.deps, visible],
  );

  const summaries = useMemo(() => rollUp(nodes, tasks, deps, today), [nodes, tasks, deps, today]);
  const attention = useMemo(() => needsAttention(tasks, today), [tasks, today]);
  const roots = useMemo(() => indexTree(nodes).roots, [nodes]);

  const counts = useMemo(() => {
    const c: Record<Health, number> = { ok: 0, risk: 0, blocked: 0 };
    for (const r of roots) c[summaries.get(r.id)?.health ?? 'ok'] += 1;
    return c;
  }, [roots, summaries]);

  const rootHealth = useMemo(
    () => roots.reduce<Health>((h, r) => worst(h, summaries.get(r.id)?.health ?? 'ok'), 'ok'),
    [roots, summaries],
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => attention[0]?.task.nodeId ?? roots[0]?.id ?? null);
  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const countdown = countdownLabel(space.eventDate, today);
  const hasTeams = nodes.length > 0;

  // On a narrow screen the details sit below the list, so bring them into view.
  const detailRef = useRef<HTMLElement>(null);
  const selectNode = (id: string) => {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() =>
        detailRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        }),
      );
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <span className="brandName">Sangam</span>
        </div>
        <h1 className="spaceName">{space.name}</h1>
        {snapshot.demo && <span className="tag">Sample data</span>}
        {countdown && <span className="countdown">{countdown}</span>}
        <span className="grow" />
        <span className="visibility">
          <span className="muted">Tree visible to</span>{' '}
          <strong>{space.treeVisibility === 'heads' ? 'Heads and coordinator' : 'Whole team'}</strong>
        </span>
        <span className="avatar" title={`${me.name}, ${me.role}`}>
          {me.name
            .split(' ')
            .filter(Boolean)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)}
        </span>
      </header>

      <div className="body">
        <main className="main">
          <div className="summaryRow">
            <h2 className="viewTitle">Tree map</h2>
            {hasTeams && counts.blocked > 0 && (
              <span className="chip blocked">
                <StatusMark health="blocked" hideLabel />
                {counts.blocked} {counts.blocked === 1 ? 'team' : 'teams'} blocked
              </span>
            )}
            {hasTeams && counts.risk > 0 && (
              <span className="chip risk">
                <StatusMark health="risk" hideLabel />
                {counts.risk} at risk
              </span>
            )}
            {hasTeams && (
              <span className="chip ok">
                <StatusMark health="ok" hideLabel />
                {counts.ok} on track
              </span>
            )}
          </div>

          {!snapshot.demo && me.role === 'coordinator' && <InviteBox code={space.inviteCode} />}

          {!hasTeams && (
            <section className="emptyState">
              <h3>Nothing to show yet</h3>
              <p className="muted">
                {me.role === 'coordinator'
                  ? 'No teams have been added. Forms to add teams and tasks are the next thing being built.'
                  : 'You are in this space, but you have not been placed in a team yet. The coordinator will do that.'}
              </p>
            </section>
          )}

          {hasTeams && (
            <>
              <section className="treeWide" aria-label="Tree map">
                <TreeMap
                  title={space.name}
                  nodes={nodes}
                  summaries={summaries}
                  deps={deps}
                  rootHealth={rootHealth}
                  selectedId={selectedId}
                  onSelect={selectNode}
                />
                <ul className="legend">
                  <li>
                    <StatusMark health="ok" />
                  </li>
                  <li>
                    <StatusMark health="risk" />
                  </li>
                  <li>
                    <StatusMark health="blocked" />
                  </li>
                  <li>
                    <span className="dashSample" aria-hidden="true" /> Waits on
                  </li>
                  <li className="muted">A team takes the worst status of anything below it.</li>
                </ul>
              </section>

              <section className="outline" aria-label="Tree outline">
                <Outline nodes={nodes} summaries={summaries} selectedId={selectedId} onSelect={selectNode} />
              </section>

              <AttentionList items={attention} nodes={nodes} members={members} today={today} onSelect={selectNode} />
            </>
          )}
        </main>

        <aside className="detailPane" aria-label="Details" ref={detailRef}>
          <DetailPanel
            node={selected}
            summary={selected ? (summaries.get(selected.id) ?? null) : null}
            nodes={nodes}
            tasks={tasks}
            deps={deps}
            members={members}
            today={today}
          />
        </aside>
      </div>
    </div>
  );
}
