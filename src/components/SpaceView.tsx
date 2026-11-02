'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countdownLabel } from '@/lib/format';
import { needsAttention, rollUp } from '@/lib/health';
import { assignableOwners, canCreateTask, canManagePeople, canManageStructure, visibleNodeIds } from '@/lib/permissions';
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
import { SetupGuide } from './SetupGuide';
import { setupProgress, type SetupStepId } from '@/lib/setup';
import { Outline } from './Outline';
import { Shape } from './StatusMark';
import { ChatView } from './chat/ChatView';
import { useChat } from './chat/useChat';
import { AlertsDialog } from './alerts/AlertsDialog';
import { useAlerts } from './alerts/useAlerts';
import { useDirect } from './dm/useDirect';
import { MyDay, OpenBoard } from './TaskViews';
import { TasksView } from './TasksView';
import { TreeMap } from './TreeMap';
import { WorkloadView } from './WorkloadView';
import { ThemeSwitch } from './ThemeSwitch';
import { SearchDialog, ShortcutsDialog, type Command } from './SearchDialog';
import { Popover } from './Popover';
import { applyTheme, setSidebarCollapsed, sidebarCollapsed } from '@/lib/theme';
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

type View = 'tree' | 'my-day' | 'tasks' | 'board' | 'chats' | 'workload' | 'event-day';
const VIEWS: { id: View; label: string; icon: 'tree' | 'day' | 'list' | 'board' | 'chat' | 'load' | 'flag' }[] = [
  { id: 'tree', label: 'Tree map', icon: 'tree' },
  { id: 'my-day', label: 'My day', icon: 'day' },
  { id: 'tasks', label: 'Tasks', icon: 'list' },
  { id: 'board', label: 'Open board', icon: 'board' },
  { id: 'chats', label: 'Chats', icon: 'chat' },
  { id: 'workload', label: 'Workload', icon: 'load' },
  { id: 'event-day', label: 'Event day', icon: 'flag' },
];
const PHONE_TABS: View[] = ['tree', 'my-day', 'tasks', 'chats'];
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
  // A phone has room for four views and a More tab; the rest live in the More sheet.
  const tabViews = views.filter((v) => PHONE_TABS.includes(v.id));
  const moreViews = views.filter((v) => !PHONE_TABS.includes(v.id));
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (!moreOpen) return;
    const shut = () => setMoreOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && shut();
    window.addEventListener('hashchange', shut);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('hashchange', shut);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);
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
  // Keyboard shortcuts, read from a ref so the handler always sees the latest state. See ShortcutsDialog.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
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

  // No team is picked at first, so the tree has the whole width; picking one slides its details in.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const edit = useMemo(() => ({ snapshot, nodes, editor, open: setDialog, notify: setToast, chat, alerts }), [snapshot, nodes, editor, chat, alerts]);
  const chatUnread = useMemo(
    () =>
      direct.unreadTotal +
      (chat.state ? groupsFor(snapshot.me, snapshot.members, chat.state.groups).reduce((n, g) => n + unreadCount(chat.state!, g.id, snapshot.me.id), 0) : 0),
    [chat.state, snapshot.me, snapshot.members, direct.unreadTotal],
  );
  const canAddTeam = canManageStructure(me, null, nodes);
  const canAddTask = nodes.length > 0 && (assignableOwners(me, members, space).length > 0 || canCreateTask(me, null, members, space));
  const coordinator = canManagePeople(me);
  const countdown = countdownLabel(space.eventDate, today);
  const hasTeams = nodes.length > 0;
  const showDetail = hasTeams && view === 'tree' && selected !== null;

  // Move focus to the details when a team is picked, and back out with Escape.
  const detailRef = useRef<HTMLElement>(null);
  const selectNode = (id: string) => {
    setSelectedId(id);
    requestAnimationFrame(() => detailRef.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (!showDetail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || dialog || document.querySelector('.popPanel')) return;
      setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDetail, dialog]);

  // The laptop sidebar can shrink to icons; the choice is applied before paint (see theme.ts).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => setCollapsed(sidebarCollapsed()), []);
  const toggleSidebar = () => {
    setSidebarCollapsed(!collapsed);
    setCollapsed(!collapsed);
  };

  const countdownText = countdown?.replace('T-', 'T−');
  const badge = (v: View) => {
    if (v === 'my-day' && dayCount > 0) return <span className="badge">{dayCount}</span>;
    if (v === 'board' && boardCount > 0) return <span className="badge">{boardCount}</span>;
    if (v === 'chats' && chatUnread > 0)
      return (
        <span className="badge strong" aria-label={`${chatUnread} unread`}>
          {chatUnread}
        </span>
      );
    return null;
  };
  const canExport = hasTeams && (view === 'tree' || view === 'board' || view === 'my-day');
  const exportCsv = () => download(csvName(space.name, 'tasks', today), tasksCsv(readable, snapshot.nodes, members));
  const alertLabel = alerts.unread ? `Alerts, ${alerts.unread} unread` : 'Alerts';

  // The invite link, copied for pasting into a group. The demo has no real link.
  const copyInvite = async () => {
    if (snapshot.demo) return setToast('The sample space has no invite link. In a real space this copies it.');
    const link = `${window.location.origin}/join/${space.inviteCode}`;
    try {
      await navigator.clipboard.writeText(link);
      setToast('Invite link copied. Paste it in your team group.');
    } catch {
      setToast(`Copy this invite link: ${link}`);
    }
  };
  const setup = useMemo(() => setupProgress({ space, nodes: snapshot.nodes, members, tasks: snapshot.tasks }), [space, snapshot.nodes, members, snapshot.tasks]);
  const setupAction = (step: SetupStepId) => {
    if (step === 'date') setDialog({ kind: 'settings' });
    else if (step === 'teams') setDialog({ kind: 'addNode', parentId: null });
    else if (step === 'heads') {
      const team = nodes.find((n) => n.parentId === null && !n.headMemberId);
      if (team) setDialog({ kind: 'editNode', nodeId: team.id });
    } else if (step === 'invite') void copyInvite();
    else if (step === 'place') setDialog({ kind: 'people' });
    else newTask();
  };

  // A new task starts in the team in view: the picked team, then the person's own team, then the first one.
  const newTask = () => {
    if (!canAddTask) return;
    const start = (view === 'tree' && selected?.id) || (me.nodeId && nodes.some((n) => n.id === me.nodeId) ? me.nodeId : null) || nodes[0].id;
    setDialog({ kind: 'addTask', nodeId: start });
  };
  const commands: Command[] = [
    ...(canAddTask ? [{ id: 'new-task', label: 'New task', icon: 'plus' as const, hint: 'C', run: newTask }] : []),
    ...(canAddTeam ? [{ id: 'add-team', label: 'Add a team', icon: 'tree' as const, run: () => setDialog({ kind: 'addNode', parentId: null }) }] : []),
    ...views.map((v, i) => ({ id: `go-${v.id}`, label: `Go to ${v.label}`, icon: v.icon, hint: String(i + 1), keywords: 'view open show', run: () => go(v.id) })),
    { id: 'alerts', label: 'Alerts and activity', icon: 'bell' as const, keywords: 'notifications', run: () => setDialog({ kind: 'alerts' }) },
    ...(hasTeams ? [{ id: 'export', label: 'Export tasks as CSV', icon: 'download' as const, keywords: 'spreadsheet excel download', run: exportCsv }] : []),
    ...(coordinator
      ? [
          { id: 'invite', label: 'Copy invite link', icon: 'copy' as const, keywords: 'join share add people', run: () => void copyInvite() },
          { id: 'people', label: 'People and roles', icon: 'people' as const, keywords: 'members invite', run: () => setDialog({ kind: 'people' }) },
          { id: 'settings', label: 'Space settings', icon: 'settings' as const, keywords: 'visibility', run: () => setDialog({ kind: 'settings' }) },
        ]
      : []),
    { id: 'theme-light', label: 'Light theme', icon: 'theme' as const, keywords: 'appearance colour', run: () => applyTheme('light') },
    { id: 'theme-dark', label: 'Dark theme', icon: 'theme' as const, keywords: 'appearance colour night', run: () => applyTheme('dark') },
    { id: 'sidebar', label: collapsed ? 'Expand the sidebar' : 'Collapse the sidebar', icon: 'sidebar' as const, hint: '[', run: toggleSidebar },
    { id: 'keys', label: 'Keyboard shortcuts', icon: 'help' as const, hint: '?', run: () => setDialog({ kind: 'shortcuts' }) },
  ];
  keys.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      setDialog({ kind: 'search' });
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || dialog || t.closest('input, textarea, select, [contenteditable], dialog')) return;
    const digit = Number(e.key);
    if (e.key === '/') setDialog({ kind: 'search' });
    else if (e.key === '?') setDialog({ kind: 'shortcuts' });
    else if (e.key.toLowerCase() === 'c' && canAddTask) newTask();
    else if (e.key === '[') toggleSidebar();
    else if (Number.isInteger(digit) && digit >= 1 && digit <= views.length) go(views[digit - 1].id);
    else return;
    e.preventDefault();
  };

  return (
    <EditProvider value={edit}>
    <div className="shell">
      <nav className="side" aria-label="Sangam">
        <div className="sideTop">
          <Link href={backHref} className="sideBrand" title={backLabel}>
            <span className="logo" aria-hidden="true">
              S
            </span>
            <span className="sideText">Sangam</span>
          </Link>
          <button
            type="button"
            className="iconButton sideToggle"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="sidebar" size={18} />
          </button>
        </div>

        <div className="sideSpace">
          <small>{snapshot.demo ? 'Event · sample' : 'Event'}</small>
          <b>{space.name}</b>
        </div>

        <div className="sideGroup">
          {canAddTask && (
            <button type="button" className="sideItem newTask" onClick={newTask} title="New task ( C )">
              <Icon name="plus" size={18} />
              <span className="sideText">New task</span>
              <kbd aria-hidden="true">C</kbd>
            </button>
          )}
          <button type="button" className="sideItem" onClick={() => setDialog({ kind: 'search' })} title="Search ( / or Ctrl K )">
            <Icon name="search" size={18} />
            <span className="sideText">Search</span>
            <kbd aria-hidden="true">/</kbd>
          </button>
          <button type="button" className="sideItem" onClick={() => setDialog({ kind: 'alerts' })} aria-label={alertLabel} title="Alerts">
            <Icon name="bell" size={18} />
            <span className="sideText">Alerts</span>
            {alerts.unread > 0 && <span className="badge strong sideEnd">{alerts.unread > 99 ? '99+' : alerts.unread}</span>}
          </button>
        </div>

        <div className="sideGroup">
          {views.map((v) => (
            <a key={v.id} className="sideItem" href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined} title={v.label}>
              <Icon name={v.icon} size={18} />
              <span className="sideText">{v.label}</span>
              {v.id === 'event-day' && countdownText ? <span className="sideMeta sideEnd">{countdownText}</span> : <span className="sideEnd">{badge(v.id)}</span>}
            </a>
          ))}
        </div>

        <div className="sideFoot">
          <Link className="sideItem" href={backHref} title={backLabel}>
            <Icon name={snapshot.demo ? 'home' : 'spaces'} size={18} />
            <span className="sideText">{backLabel}</span>
          </Link>
          <ThemeSwitch compact />
          <div className="sideUser" title={`${me.name}, ${ROLE_LABEL[me.role]}`}>
            <span className="avatar" aria-hidden="true">
              {initials(me.name)}
            </span>
            <span>
              <b>{me.name}</b>
              <small>{ROLE_LABEL[me.role]}</small>
            </span>
          </div>
        </div>
      </nav>

      <div className="shellBody">
        <header className="pageHead">
          <Link className="iconButton phoneOnly" href={backHref} aria-label={backLabel}>
            <Icon name="back" size={20} />
          </Link>
          <div className="pageTitle">
            <span className="eyebrow">
              <span>{space.name}</span>
              {/* On a phone, Event day itself is in the More menu; this is only the count. */}
              {countdownText && <span className="phoneOnlyText">· {countdownText}</span>}
            </span>
            <h1>{VIEWS.find((v) => v.id === view)?.label}</h1>
          </div>
          <div className="pageActions">
            <button type="button" className="iconButton phoneOnly" onClick={() => setDialog({ kind: 'search' })} aria-label="Search">
              <Icon name="search" size={20} />
            </button>
            <button type="button" className="iconButton phoneOnly" onClick={() => setDialog({ kind: 'alerts' })} aria-label={alertLabel}>
              <Icon name="bell" size={20} />
              {alerts.unread > 0 && (
                <span className="badge strong" aria-hidden="true">
                  {alerts.unread > 99 ? '99+' : alerts.unread}
                </span>
              )}
            </button>
            {canAddTeam && hasTeams && view === 'tree' && (
              <button type="button" className="button secondary wideOnlyFlex" onClick={() => setDialog({ kind: 'addNode', parentId: null })}>
                <Icon name="tree" size={16} />
                Add team
              </button>
            )}
            {canAddTask && view !== 'chats' && view !== 'event-day' && (
              <button type="button" className="button" onClick={newTask} title="New task ( C )">
                <Icon name="plus" size={16} />
                <span className="wideText">New task</span>
              </button>
            )}
            {(canExport || coordinator || (canAddTeam && hasTeams && view === 'tree')) && (
            <Popover trigger={<Icon name="more" size={20} />} label="More actions">
              {(closeMenu) => (
                <>
                  {canAddTeam && hasTeams && view === 'tree' && (
                    <button
                      type="button"
                      className="menuItem phoneOnly"
                      onClick={() => {
                        closeMenu();
                        setDialog({ kind: 'addNode', parentId: null });
                      }}
                    >
                      <Icon name="tree" size={18} />
                      Add a team
                    </button>
                  )}
                  {canExport && (
                    <button
                      type="button"
                      className="menuItem"
                      onClick={() => {
                        closeMenu();
                        exportCsv();
                      }}
                    >
                      <Icon name="download" size={18} />
                      Export tasks as CSV
                    </button>
                  )}
                  {coordinator && (
                    <>
                      <button
                        type="button"
                        className="menuItem"
                        onClick={() => {
                          closeMenu();
                          void copyInvite();
                        }}
                      >
                        <Icon name="copy" size={18} />
                        Copy invite link
                      </button>
                      <button
                        type="button"
                        className="menuItem"
                        onClick={() => {
                          closeMenu();
                          setDialog({ kind: 'people' });
                        }}
                      >
                        <Icon name="people" size={18} />
                        People and roles
                      </button>
                      <button
                        type="button"
                        className="menuItem"
                        onClick={() => {
                          closeMenu();
                          setDialog({ kind: 'settings' });
                        }}
                      >
                        <Icon name="settings" size={18} />
                        Space settings
                      </button>
                    </>
                  )}
                </>
              )}
            </Popover>
            )}
          </div>
        </header>

        {snapshot.demo && (
          <div className="demoBar">
            <span>
              <strong>Sample data.</strong> Switch person to see what each role sees.
            </span>
            <label className="viewAs">
              <span className="sr-only">Viewing as</span>
              <select value={me.id} onChange={(e) => viewAs(e.target.value)} aria-label="Viewing as">
                {[...members]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {ROLE_LABEL[m.role]}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        )}

        <div className="work">
          <main className="main">
            {view === 'tree' && me.role === 'coordinator' && (
              <SetupGuide spaceId={space.id} spaceName={space.name} progress={setup} onAction={setupAction} />
            )}
            {view === 'tree' && hasTeams && (
              <div className="summary">
                <div className="sumDone">
                  <span>
                    <b>{doneCount}</b> of <span className="mono">{tasks.length}</span> tasks done
                  </span>
                  <span className="progress" aria-hidden="true">
                    <i style={{ width: `${tasks.length ? Math.round((100 * doneCount) / tasks.length) : 0}%` }} />
                  </span>
                </div>
                <ul className="sumCounts" aria-label="Teams by status">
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
                <Popover trigger={<Icon name="help" size={18} />} label="How to read the map" kind="text">
                  <h3>How to read the map</h3>
                  <ul className="legend">
                    <li>
                      <span className="ticks">
                        <i className="done" />
                        <i />
                      </span>
                      One square per task: grey done, light open
                    </li>
                    <li>
                      <span className="ticks">
                        <i className="overdue" />
                        <i className="blocked" />
                      </span>
                      Amber overdue, red blocked
                    </li>
                    <li>
                      <span className="dash" />
                      Dashed line: one team waits on another
                    </li>
                    <li>
                      <Shape health="blocked" />A team shows the worst status below it
                    </li>
                  </ul>
                </Popover>
              </div>
            )}
            {view === 'my-day' && <MyDay tasks={readable} onBoard={() => go('board')} />}
            {view === 'tasks' && <TasksView tasks={readable} />}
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
                  <div className="buttonRow" style={{ marginTop: 16 }}>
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

          {showDetail && (
            <aside className="detailPane" aria-label={`Details: ${selected.name}`} ref={detailRef}>
              <DetailPanel
                spaceName={space.name}
                node={selected}
                summary={summaries.get(selected.id) ?? null}
                nodes={nodes}
                tasks={tasks}
                deps={deps}
                members={members}
                today={today}
                onClose={() => setSelectedId(null)}
              />
            </aside>
          )}
        </div>

        <nav className="tabbar" aria-label="Views">
          {tabViews.map((v) => (
            <a key={v.id} href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined}>
              <span className="tabIcon">
                <Icon name={v.icon} size={22} />
                {badge(v.id)}
              </span>
              {v.label}
            </a>
          ))}
          <button
            type="button"
            className={moreViews.some((v) => v.id === view) ? 'on' : undefined}
            aria-expanded={moreOpen}
            aria-controls="more-sheet"
            onClick={() => setMoreOpen((o) => !o)}
          >
            <span className="tabIcon">
              <Icon name="more" size={22} />
              {boardCount > 0 && <span className="dot" aria-hidden="true" />}
            </span>
            More
          </button>
        </nav>
        {moreOpen && (
          <>
            <div className="sheetBackdrop" onClick={() => setMoreOpen(false)} aria-hidden="true" />
            <div className="sheet" id="more-sheet" role="dialog" aria-label="More">
              <div className="sheetGrip" aria-hidden="true" />
              {moreViews.map((v) => (
                <a key={v.id} className="menuItem" href={`#${v.id}`} aria-current={view === v.id ? 'page' : undefined}>
                  <Icon name={v.icon} size={20} />
                  {v.label}
                  <span className="sideEnd">
                    {v.id === 'event-day' && countdownText ? <span className="sideMeta">{countdownText}</span> : badge(v.id)}
                  </span>
                </a>
              ))}
              <div className="menuSep" />
              <ThemeSwitch compact className="menuItem" />
              <Link className="menuItem" href={backHref}>
                <Icon name={snapshot.demo ? 'home' : 'spaces'} size={20} />
                {backLabel}
              </Link>
              <p className="sheetWho">
                Signed in as <b>{me.name}</b>, {ROLE_LABEL[me.role].toLowerCase()}
              </p>
            </div>
          </>
        )}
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
    {dialog?.kind === 'shortcuts' && <ShortcutsDialog views={views.map((v) => v.label)} canAddTask={canAddTask} onClose={close} />}
    {dialog?.kind === 'search' && (
      <SearchDialog
        commands={commands}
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
