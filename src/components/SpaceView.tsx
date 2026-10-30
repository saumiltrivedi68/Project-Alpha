'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countdownLabel } from '@/lib/format';
import { needsAttention, rollUp } from '@/lib/health';
import { canManagePeople, canManageStructure, visibleNodeIds } from '@/lib/permissions';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { indexTree } from '@/lib/tree';
import { groupsFor, unreadCount } from '@/lib/chat';
import { myDay, openBoard, readableTasks } from '@/lib/views';
import type { Health } from '@/lib/types';
import { AttentionList } from './AttentionList';
import { DetailPanel } from './DetailPanel';
import { type DialogState, EditProvider, useSpaceEditor } from './edit/EditContext';
import { ROLE_LABEL } from './edit/labels';
import { AddNodeDialog, EditNodeDialog } from './edit/NodeDialog';
import { PeopleDialog, SettingsDialog } from './edit/SpaceDialogs';
import { TaskDialog } from './edit/TaskDialog';
import { Icon } from './Icon';
import { InviteBox } from './InviteBox';
import { Outline } from './Outline';
import { Shape } from './StatusMark';
import { ChatView } from './chat/ChatView';
import { useChat } from './chat/useChat';
import { AlertsDialog } from './alerts/AlertsDialog';
import { useAlerts } from './alerts/useAlerts';
import { useDirect } from './dm/useDirect';
import { MyDay, OpenBoard } from './TaskViews';
import { TreeMap } from './TreeMap';
import { WorkloadView } from './WorkloadView';
import { ThemeSwitch } from './ThemeSwitch';
import { SearchDialog } from './SearchDialog';
import { EventDayView, RunItemDialog } from './EventDayView';
import { canSeeWorkload } from '@/lib/workload';
import { csvName, download, tasksCsv } from '@/lib/csv';
import { teamCount, templateBlocker, TEMPLATES } from '@/lib/templates';

interface Props {
  snapshot: SpaceSnapshot;
  /** Where "back" goes: the spaces list for a real space, the home page for the demo. */
  backHref: string;
  backLabel: string;
}

const DONE_SEGMENTS = 30;

type View = 'tree' | 'my-day' | 'board' | 'chats' | 'workload' | 'event-day';
const VIEWS: { id: View; label: string; icon: 'tree' | 'day' | 'board' | 'chat' | 'load' | 'flag' }[] = [
  { id: 'tree', label: 'Tree map', icon: 'tree' },
  { id: 'my-day', label: 'My day', icon: 'day' },
  { id: 'board', label: 'Open board', icon: 'board' },
  { id: 'chats', label: 'Chats', icon: 'chat' },
  { id: 'workload', label: 'Workload', icon: 'load' },
  // Reached from the countdown and the rail, not a tab, so phones keep five tabs.
  { id: 'event-day', label: 'Event day', icon: 'flag' },
];
// "#chats:group:<id>" opens a chat directly; the part before the first colon picks the view.
const viewFromHash = (hash: string): View => VIEWS.find((v) => `#${v.id}` === hash.split(':')[0])?.id ?? 'tree';

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function SpaceView({ snapshot: loaded, backHref, backLabel }: Props) {
  const { snapshot, editor, viewAs } = useSpaceEditor(loaded);
  const chat = useChat(snapshot, editor);
  const alerts = useAlerts(snapshot);
  const direct = useDirect(snapshot);
  const { space, me, members, today } = snapshot;
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);
  const close = useCallback(() => setDialog(null), []);

  // Each view has its own link (#my-day, #board), so the back button and shared links work.
  const [hashView, setView] = useState<View>('tree');
  // Workload is for coordinators, heads and sub-heads; anyone else who follows a link to it gets the tree.
  const views = canSeeWorkload(me) ? VIEWS : VIEWS.filter((v) => v.id !== 'workload');
  const tabViews = views.filter((v) => v.id !== 'event-day');
  const view = views.some((v) => v.id === hashView) ? hashView : 'tree';
  useEffect(() => {
    const sync = () => setView(viewFromHash(window.location.hash));
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const go = (v: View) => {
    window.location.hash = v;
  };
  // "/" opens search, unless someone is typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable], dialog')) return;
      e.preventDefault();
      setDialog({ kind: 'search' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Show only what this person is allowed to see.
  const visible = useMemo(() => visibleNodeIds(me, space, snapshot.nodes), [me, space, snapshot.nodes]);
  const nodes = useMemo(() => snapshot.nodes.filter((n) => visible.has(n.id)), [snapshot.nodes, visible]);
  const tasks = useMemo(() => snapshot.tasks.filter((t) => visible.has(t.nodeId)), [snapshot.tasks, visible]);
  // My day and the open board also need tasks in teams this person's tree does not show.
  const readable = useMemo(() => readableTasks(snapshot), [snapshot]);
  const dayCount = useMemo(() => myDay(readable, snapshot.me.id, snapshot.today).reduce((n, g) => n + g.tasks.length, 0), [readable, snapshot.me.id, snapshot.today]);
  const boardCount = useMemo(() => openBoard(readable).length, [readable]);
  const deps = useMemo(
    () => snapshot.deps.filter((d) => visible.has(d.nodeId) && visible.has(d.waitsOnNodeId)),
    [snapshot.deps, visible],
  );
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);

  const summaries = useMemo(() => rollUp(nodes, tasks, deps, today), [nodes, tasks, deps, today]);
  const attention = useMemo(() => needsAttention(tasks, today), [tasks, today]);
  const roots = useMemo(() => indexTree(nodes).roots, [nodes]);

  const counts = useMemo(() => {
    const c: Record<Health, number> = { ok: 0, risk: 0, blocked: 0 };
    for (const r of roots) c[summaries.get(r.id)?.health ?? 'ok'] += 1;
    return c;
  }, [roots, summaries]);
  const doneCount = tasks.filter((t) => t.status === 'done').length;

  const [selectedId, setSelectedId] = useState<string | null>(() => attention[0]?.task.nodeId ?? roots[0]?.id ?? null);
  const selected = nodes.find((n) => n.id === selectedId) ?? nodes.find((n) => n.id === roots[0]?.id) ?? null;
  const edit = useMemo(() => ({ snapshot, nodes, editor, open: setDialog, notify: setToast, chat, alerts }), [snapshot, nodes, editor, chat, alerts]);
  const chatUnread = useMemo(
    () =>
      direct.unreadTotal +
      (chat.state ? groupsFor(snapshot.me, snapshot.members, chat.state.groups).reduce((n, g) => n + unreadCount(chat.state!, g.id, snapshot.me.id), 0) : 0),
    [chat.state, snapshot.me, snapshot.members, direct.unreadTotal],
  );
  const canAddTeam = canManageStructure(me, null, nodes);
  const coordinator = canManagePeople(me);
  const countdown = countdownLabel(space.eventDate, today);
  const hasTeams = nodes.length > 0;

  // On a narrow screen the details sit below the list, so bring them into view.
  const detailRef = useRef<HTMLElement>(null);
  const selectNode = (id: string) => {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
    }
  };

  return (
    <EditProvider value={edit}>
    <div className="shell">
      <nav className="rail" aria-label="Sangam">
        <span className="logo" aria-hidden="true">
          S
        </span>
        {views.map((v) => (
          <a key={v.id} href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined} title={v.label}>
            <Icon name={v.icon} label={v.label} />
          </a>
        ))}
        <Link href={backHref} title={backLabel}>
          <Icon name={snapshot.demo ? 'home' : 'spaces'} label={backLabel} />
        </Link>
        <ThemeSwitch compact />
        <span className="avatar" title={`${me.name}, ${me.role.replace('_', '-')}`}>
          {initials(me.name)}
        </span>
      </nav>

      <div className="shellBody">
        <header className="strip">
          <div className="cell back">
            <Link href={backHref} aria-label={backLabel}>
              <Icon name="back" size={22} />
            </Link>
          </div>
          <div className="cell name">
            <span className="label">{snapshot.demo ? 'Event · sample data' : 'Event'}</span>
            <h1>{space.name}</h1>
          </div>
          {countdown && (
            <a className="cell countdown" href="#event-day" aria-label={`Event day: ${countdown.replace('T-', 'T minus ')}`}>
              <span className="label">Countdown</span>
              <span className="value">{countdown.replace('T-', 'T−')}</span>
            </a>
          )}
          <div className="cell bell">
            <button type="button" className="iconButton" onClick={() => setDialog({ kind: 'search' })} aria-label="Search" title="Search ( / )">
              <Icon name="search" size={22} />
            </button>
            <button
              type="button"
              className="iconButton"
              onClick={() => setDialog({ kind: 'alerts' })}
              aria-label={alerts.unread ? `Alerts, ${alerts.unread} unread` : 'Alerts'}
              title="Alerts"
            >
              <Icon name="bell" size={22} />
              {alerts.unread > 0 && (
                <span className="bellCount" aria-hidden="true">
                  {alerts.unread > 99 ? '99+' : alerts.unread}
                </span>
              )}
            </button>
          </div>
          {hasTeams && (
            <div className="cell wideOnly">
              <span className="label">
                Tasks done · <span className="mono">{doneCount}/{tasks.length}</span>
              </span>
              <span className="doneBar" aria-hidden="true">
                {Array.from({ length: DONE_SEGMENTS }, (_, i) => (
                  <i key={i} className={tasks.length && i < Math.round((DONE_SEGMENTS * doneCount) / tasks.length) ? 'on' : ''} />
                ))}
              </span>
            </div>
          )}
          {hasTeams && (
            <div className="cell counts" aria-label="Teams by status">
              <span className="count blocked">
                <Shape health="blocked" />
                <b>{counts.blocked}</b>
                <span className="label">blocked</span>
              </span>
              <span className="count risk">
                <Shape health="risk" />
                <b>{counts.risk}</b>
                <span className="label">at risk</span>
              </span>
              <span className="count ok">
                <Shape health="ok" />
                <b>{counts.ok}</b>
                <span className="label">on track</span>
              </span>
            </div>
          )}
          <div className="cell wideOnly end">
            <span className="label">Tree visible to</span>
            <span>{space.treeVisibility === 'heads' ? 'Heads and coordinator' : 'Whole team'}</span>
          </div>
        </header>

        <div className={`work${hasTeams && view === 'tree' ? '' : ' noDetail'}`}>
          <main className="main">
            <nav className="tabs" aria-label="Views">
              {tabViews.map((v) => (
                <a key={v.id} href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined}>
                  <Icon name={v.icon} size={18} />
                  {v.label}
                  {v.id === 'my-day' && <span className="count">{dayCount}</span>}
                  {v.id === 'board' && <span className="count">{boardCount}</span>}
                  {v.id === 'chats' && chatUnread > 0 && <span className="count unread">{chatUnread}</span>}
                </a>
              ))}
            </nav>
            <div className="viewHead">
              <h2>{VIEWS.find((v) => v.id === view)?.label}</h2>
              {snapshot.demo && <span className="tag">Sample data</span>}
              <div className="viewTools">
                {canAddTeam && hasTeams && view === 'tree' && (
                  <button type="button" className="button small" onClick={() => setDialog({ kind: 'addNode', parentId: null })}>
                    <Icon name="plus" size={16} />
                    Add team
                  </button>
                )}
                {hasTeams && (view === 'tree' || view === 'board' || view === 'my-day') && (
                  <button
                    type="button"
                    className="button small secondary"
                    onClick={() => download(csvName(space.name, 'tasks', today), tasksCsv(readable, snapshot.nodes, members))}
                    title="Every task you can see, as a spreadsheet"
                  >
                    <Icon name="download" size={16} />
                    Export CSV
                  </button>
                )}
                {coordinator && (
                  <>
                    <button type="button" className="button small secondary" onClick={() => setDialog({ kind: 'people' })}>
                      <Icon name="people" size={16} />
                      People
                    </button>
                    <button type="button" className="button small secondary" onClick={() => setDialog({ kind: 'settings' })}>
                      <Icon name="settings" size={16} />
                      Settings
                    </button>
                  </>
                )}
                {snapshot.demo && (
                  <label className="viewAs">
                    <span className="label">Viewing as</span>
                    <select value={me.id} onChange={(e) => viewAs(e.target.value)}>
                      {[...members]
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} · {ROLE_LABEL[m.role]}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
              {hasTeams && view === 'tree' && (
                <ul className="legend" aria-label="Legend">
                  <li>
                    <span className="ticks">
                      <i className="done" />
                    </span>
                    done
                  </li>
                  <li>
                    <span className="ticks">
                      <i />
                    </span>
                    open
                  </li>
                  <li>
                    <span className="ticks">
                      <i className="overdue" />
                    </span>
                    overdue
                  </li>
                  <li>
                    <span className="ticks">
                      <i className="blocked" />
                    </span>
                    blocked
                  </li>
                  {deps.length > 0 && (
                    <li>
                      <span className="dash" />
                      waits on
                    </li>
                  )}
                  <li>A team shows the worst status below it</li>
                </ul>
              )}
            </div>

            {view === 'tree' && !snapshot.demo && me.role === 'coordinator' && <InviteBox code={space.inviteCode} />}
            {view === 'my-day' && <MyDay tasks={readable} onBoard={() => go('board')} />}
            {view === 'board' && <OpenBoard tasks={readable} />}
            {view === 'chats' && <ChatView chat={chat} direct={direct} />}
            {view === 'workload' && <WorkloadView tasks={readable} />}
            {view === 'event-day' && <EventDayView nodes={nodes} tasks={tasks} deps={deps} onEdit={(id) => setDialog({ kind: 'runItem', id })} />}

            {view === 'tree' && !hasTeams && (
              <section className="empty">
                <h3>No teams yet</h3>
                <p>
                  {canAddTeam
                    ? 'Start with the big teams, such as Marketing, Show Management and Hospitality & Transport. Each one can have sub-teams, a head and its own tasks.'
                    : 'You are in this space, but the coordinator has not placed you in a team yet. Your team will appear here once they do.'}
                </p>
                {canAddTeam && (
                  <div className="buttonRow" style={{ marginTop: 14 }}>
                    <button type="button" className="button" onClick={() => setDialog({ kind: 'addNode', parentId: null })}>
                      <Icon name="plus" size={18} />
                      Add the first team
                    </button>
                  </div>
                )}
                {!templateBlocker(snapshot) && (
                  <div className="templates">
                    <h4 className="label">Or start from a template</h4>
                    <div className="templateGrid">
                      {Object.values(TEMPLATES).map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          className="templateCard"
                          onClick={async () => {
                            const r = await editor.applyTemplate(t.key);
                            const subs = teamCount(t) - t.teams.length;
                            setToast(
                              r.ok
                                ? `Added ${t.teams.length} teams${subs ? ` and ${subs} sub-teams` : ''}. Rename or delete any you do not need.`
                                : r.error,
                            );
                          }}
                        >
                          <b>{t.label}</b>
                          <span>{t.description}</span>
                          <span className="mono">
                            {t.teams.length} teams{teamCount(t) > t.teams.length ? `, ${teamCount(t) - t.teams.length} sub-teams` : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {view === 'tree' && hasTeams && (
              <>
                <section className="treeWide" aria-label="Tree map">
                  <TreeMap
                    nodes={nodes}
                    summaries={summaries}
                    deps={deps}
                    memberName={memberName}
                    selectedId={selectedId}
                    onSelect={selectNode}
                  />
                </section>
                <section className="outline" aria-label="Teams">
                  <Outline nodes={nodes} summaries={summaries} selectedId={selectedId} onSelect={selectNode} />
                </section>
                <AttentionList items={attention} nodes={nodes} members={members} today={today} onSelect={selectNode} />
              </>
            )}
          </main>

          {hasTeams && view === 'tree' && (
            <aside className="detailPane" aria-label="Details" ref={detailRef}>
              <DetailPanel
                spaceName={space.name}
                node={selected}
                summary={selected ? (summaries.get(selected.id) ?? null) : null}
                nodes={nodes}
                tasks={tasks}
                deps={deps}
                members={members}
                today={today}
              />
            </aside>
          )}
        </div>
      </div>
    </div>
    {dialog?.kind === 'addNode' && <AddNodeDialog parentId={dialog.parentId} onClose={close} />}
    {dialog?.kind === 'editNode' && <EditNodeDialog nodeId={dialog.nodeId} onClose={close} />}
    {dialog?.kind === 'addTask' && <TaskDialog nodeId={dialog.nodeId} openBoard={dialog.openBoard} onClose={close} />}
    {dialog?.kind === 'task' && <TaskDialog taskId={dialog.taskId} onClose={close} />}
    {dialog?.kind === 'settings' && <SettingsDialog onClose={close} />}
    {dialog?.kind === 'people' && <PeopleDialog onClose={close} />}
    {dialog?.kind === 'alerts' && <AlertsDialog onClose={close} />}
    {dialog?.kind === 'runItem' && <RunItemDialog id={dialog.id} onClose={close} />}
    {dialog?.kind === 'search' && (
      <SearchDialog
        onClose={close}
        onTeam={(id) => {
          go('tree');
          selectNode(id);
        }}
      />
    )}
    <p className={toast ? 'toast' : 'sr-only'} role="status">
      {toast && <Icon name="check" size={18} />}
      {toast}
    </p>
    </EditProvider>
  );
}
