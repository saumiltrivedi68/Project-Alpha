'use client';

import { useEffect, useMemo, useState } from 'react';
import { csvName, download, tasksCsv } from '@/lib/csv';
import { dueLabel, dueShort } from '@/lib/format';
import { daysUntil, taskHealth } from '@/lib/health';
import {
  byDueDay,
  calendarWeeks,
  DEFAULT_FILTER,
  filterTasks,
  GROUP_LABEL,
  groupTasks,
  monthLabel,
  monthOf,
  PRESET_LABEL,
  PRESETS,
  shiftMonth,
  type GroupBy,
  type TaskFilter,
} from '@/lib/taskList';
import type { Task, TaskStatus } from '@/lib/types';
import { useEdit } from './edit/EditContext';
import { memberOptions, nodeOptions, nodePath } from './edit/labels';
import { Icon } from './Icon';
import { Shape } from './StatusMark';
import { TaskExtras } from './TaskViews';

const STATE: Record<TaskStatus, string> = { todo: 'To do', doing: 'Doing', done: 'Done', blocked: 'Blocked' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MODE_KEY = 'sangam.tasks.mode';
const GROUP_KEY = 'sangam.tasks.group';

type Mode = 'list' | 'calendar';

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = window.localStorage.getItem(key);
    return allowed.includes(v as T) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts for this visit.
  }
}

/** One task as a row: status, title, where and who, extras, due. */
function TaskRow({ task }: { task: Task }) {
  const { snapshot, nodes, open } = useEdit();
  const { today, members } = snapshot;
  const owner = task.ownerMemberId
    ? task.ownerMemberId === snapshot.me.id
      ? 'You'
      : (members.find((m) => m.id === task.ownerMemberId)?.name ?? 'Someone')
    : task.openToClaim
      ? 'Open board'
      : 'Nobody yet';
  const late = task.status !== 'done' && task.dueAt !== null && daysUntil(task.dueAt, today) < 0;
  return (
    <li className="viewRow">
      <button type="button" className="viewRowMain taskRow" onClick={() => open({ kind: 'task', taskId: task.id })}>
        <span className={`taskState ${task.status}`}>{STATE[task.status]}</span>
        <span className="viewTitle">
          <span className={task.status === 'done' ? 'doneTitle' : undefined}>{task.title}</span>
          <span className="viewMeta">
            {nodePath(nodes, task.nodeId) || 'Another team'} · {owner}
            {task.status === 'blocked' && task.blockedReason ? <span className="errorText"> · {task.blockedReason}</span> : null}
          </span>
        </span>
        <span className="extrasCell">
          <TaskExtras taskId={task.id} />
        </span>
        <span className={`due${late ? ' late' : ''}`} aria-label={task.status === 'done' ? 'Done' : dueLabel(task.dueAt, today)}>
          {task.status === 'done' ? '' : dueShort(task.dueAt, today)}
        </span>
      </button>
    </li>
  );
}

/** A month of deadlines. A day shows its tasks below the grid when picked. */
function CalendarView({ tasks }: { tasks: Task[] }) {
  const { snapshot, open } = useEdit();
  const { today, space } = snapshot;
  const [month, setMonth] = useState(monthOf(today));
  const [picked, setPicked] = useState<string | null>(today);
  const weeks = useMemo(() => calendarWeeks(month), [month]);
  const byDay = useMemo(() => byDueDay(tasks), [tasks]);
  const undated = tasks.filter((t) => !t.dueAt).length;
  const dayTasks = picked ? (byDay.get(picked) ?? []) : [];
  const SHOWN = 3;

  const longDay = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  return (
    <div className="calendar">
      <div className="calHead">
        <h2>{monthLabel(month)}</h2>
        <div className="calNav">
          <button type="button" className="button small secondary" onClick={() => (setMonth(monthOf(today)), setPicked(today))}>
            Today
          </button>
          <button type="button" className="iconButton" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
            <Icon name="back" size={18} />
          </button>
          <button type="button" className="iconButton" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
            <Icon name="chevR" size={18} />
          </button>
          {space.eventDate && monthOf(space.eventDate) !== month && (
            <button type="button" className="button small secondary" onClick={() => (setMonth(monthOf(space.eventDate!)), setPicked(space.eventDate))}>
              <Icon name="flag" size={16} />
              Event day
            </button>
          )}
        </div>
      </div>

      <div className="calGrid" role="grid" aria-label={monthLabel(month)}>
        <div className="calRow calWeekdays" role="row">
          {WEEKDAYS.map((d) => (
            <span key={d} role="columnheader">
              {d}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0].iso} className="calRow" role="row">
            {week.map((d) => {
              const list = byDay.get(d.iso) ?? [];
              const isEvent = d.iso === space.eventDate;
              const cls = ['calDay', d.inMonth ? '' : 'out', d.iso === today ? 'today' : '', isEvent ? 'event' : '', picked === d.iso ? 'picked' : '']
                .filter(Boolean)
                .join(' ');
              const late = list.some((t) => t.status !== 'done' && d.iso < today);
              return (
                <div key={d.iso} role="gridcell" className={cls} aria-selected={picked === d.iso}>
                  <button
                    type="button"
                    className="calDayButton"
                    onClick={() => setPicked(d.iso)}
                    aria-label={`${longDay(d.iso)}${isEvent ? ', event day' : ''}: ${list.length ? `${list.length} ${list.length === 1 ? 'task' : 'tasks'} due` : 'nothing due'}`}
                  >
                    <span className="calNum">{d.day}</span>
                    {isEvent && <span className="calEvent">Event</span>}
                    {list.length > 0 && (
                      <span className={`calDots${late ? ' late' : ''}`} aria-hidden="true">
                        {list.length}
                      </span>
                    )}
                  </button>
                  <ul className="calChips" aria-hidden="true">
                    {list.slice(0, SHOWN).map((t) => {
                      const h = taskHealth(t, today);
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            tabIndex={-1}
                            className={`calChip ${t.status === 'done' ? 'done' : (h ?? 'ok')}`}
                            onClick={() => open({ kind: 'task', taskId: t.id })}
                            title={t.title}
                          >
                            {t.status === 'done' ? <Icon name="check" size={11} /> : <Shape health={h ?? 'ok'} size={7} />}
                            <span>{t.title}</span>
                          </button>
                        </li>
                      );
                    })}
                    {list.length > SHOWN && (
                      <li>
                        <button type="button" tabIndex={-1} className="calMore" onClick={() => setPicked(d.iso)}>
                          {list.length - SHOWN} more
                        </button>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {picked && (
        <section className="panel" aria-live="polite" aria-labelledby="cal-day">
          <div className="panelHead">
            <h2 id="cal-day">
              {longDay(picked)}
              {picked === space.eventDate ? ' · event day' : ''}
            </h2>
            <span className="label">
              {dayTasks.length === 0 ? 'Nothing due' : `${dayTasks.length} ${dayTasks.length === 1 ? 'task' : 'tasks'} due`}
            </span>
          </div>
          {dayTasks.length > 0 && (
            <ul>
              {dayTasks.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          )}
        </section>
      )}
      {undated > 0 && (
        <p className="muted small">
          {undated} {undated === 1 ? 'task has' : 'tasks have'} no due date and {undated === 1 ? 'is' : 'are'} not on the calendar. Switch to the list to see{' '}
          {undated === 1 ? 'it' : 'them'}.
        </p>
      )}
    </div>
  );
}

/** Every task this person may read, narrowed, grouped or laid out by date. */
export function TasksView({ tasks }: { tasks: Task[] }) {
  const { snapshot, nodes } = useEdit();
  const { me, members, today, space } = snapshot;
  const [filter, setFilter] = useState<TaskFilter>(DEFAULT_FILTER);
  const [groupBy, setGroupBy] = useState<GroupBy>('due');
  const [mode, setMode] = useState<Mode>('list');
  const [showTools, setShowTools] = useState(false);
  useEffect(() => {
    setMode(readPref<Mode>(MODE_KEY, ['list', 'calendar'], 'list'));
    setGroupBy(readPref<GroupBy>(GROUP_KEY, ['due', 'team', 'owner', 'status', 'none'], 'due'));
  }, []);

  const ctx = useMemo(() => ({ nodes, members, meId: me.id, today }), [nodes, members, me.id, today]);
  const shown = useMemo(() => filterTasks(tasks, filter, ctx), [tasks, filter, ctx]);
  const groups = useMemo(() => groupTasks(shown, groupBy, ctx), [shown, groupBy, ctx]);
  const counts = useMemo(
    () => Object.fromEntries(PRESETS.map((p) => [p, filterTasks(tasks, { ...filter, preset: p }, ctx).length])) as Record<string, number>,
    [tasks, filter, ctx],
  );
  const presetTotal = useMemo(() => filterTasks(tasks, { ...DEFAULT_FILTER, preset: filter.preset }, ctx).length, [tasks, filter.preset, ctx]);
  const set = (patch: Partial<TaskFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const narrowedSelects = Number(filter.teamId !== null) + Number(filter.ownerId !== null);
  const narrowed = filter.teamId !== null || filter.ownerId !== null || filter.text.trim() !== '';

  const teams = nodeOptions(nodes);
  const people = memberOptions(members, me.id);
  const hasBoard = tasks.some((t) => t.openToClaim);

  return (
    <div className="tasksView">
      <div className="presetBar" role="tablist" aria-label="Show">
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={filter.preset === p}
            className={`presetChip${filter.preset === p ? ' on' : ''}${p === 'overdue' && counts[p] > 0 ? ' alert' : ''}`}
            onClick={() => set({ preset: p })}
          >
            {PRESET_LABEL[p]}
            <span className="mono">{counts[p]}</span>
          </button>
        ))}
      </div>

      <div className="taskTools">
        <label className="field searchField grow">
          <span className="sr-only">Filter by title, team or person</span>
          <Icon name="search" size={16} />
          <input type="search" value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="Filter tasks" />
        </label>
        <button
          type="button"
          className={`button secondary filtersToggle${narrowedSelects ? ' active' : ''}`}
          aria-expanded={showTools}
          aria-controls="task-tools"
          onClick={() => setShowTools((v) => !v)}
        >
          <Icon name="settings" size={16} />
          Filters{narrowedSelects ? ` · ${narrowedSelects}` : ''}
        </button>
        <div className={`moreTools${showTools ? ' open' : ''}`} id="task-tools">
        <label className="toolSelect">
          <span className="sr-only">Team</span>
          <select value={filter.teamId ?? ''} onChange={(e) => set({ teamId: e.target.value || null })}>
            <option value="">All teams</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="toolSelect">
          <span className="sr-only">Person</span>
          <select value={filter.ownerId ?? ''} onChange={(e) => set({ ownerId: e.target.value || null })}>
            <option value="">Anyone</option>
            {hasBoard && <option value="board">Open board</option>}
            <option value="none">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {mode === 'list' && (
          <label className="toolSelect">
            <span className="sr-only">Group by</span>
            <select
              value={groupBy}
              onChange={(e) => {
                setGroupBy(e.target.value as GroupBy);
                writePref(GROUP_KEY, e.target.value);
              }}
            >
              {(Object.keys(GROUP_LABEL) as GroupBy[]).map((g) => (
                <option key={g} value={g}>
                  {g === 'none' ? GROUP_LABEL[g] : `Group by ${GROUP_LABEL[g].toLowerCase()}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="iconButton"
          onClick={() => download(csvName(space.name, 'tasks', today), tasksCsv(shown, snapshot.nodes, members))}
          aria-label={`Export these ${shown.length} tasks as CSV`}
          title={`Export these ${shown.length} tasks as CSV`}
          disabled={shown.length === 0}
        >
          <Icon name="download" size={18} />
        </button>
        </div>
        <div className="modeSwitch" role="radiogroup" aria-label="Layout">
          {(['list', 'calendar'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setMode(m);
                writePref(MODE_KEY, m);
              }}
            >
              <Icon name={m === 'list' ? 'list' : 'day'} size={16} />
              <span className="modeText">{m === 'list' ? 'List' : 'Calendar'}</span>
            </button>
          ))}
        </div>
      </div>

      {narrowed && (
        <p className="filterNote">
          Showing {shown.length} of {presetTotal}.{' '}
          <button type="button" className="linkish" onClick={() => setFilter({ ...DEFAULT_FILTER, preset: filter.preset })}>
            Clear filters
          </button>
        </p>
      )}

      {mode === 'calendar' ? (
        <CalendarView tasks={shown} />
      ) : groups.length === 0 ? (
        <section className="empty">
          <h3>{tasks.length === 0 ? 'No tasks yet' : 'Nothing matches'}</h3>
          <p>
            {tasks.length === 0
              ? 'Tasks you can see show up here once a team has some. Open a team on the tree to add the first one.'
              : filter.preset === 'overdue'
                ? 'Nothing is overdue. Good going.'
                : filter.preset === 'blocked'
                  ? 'Nothing is blocked right now.'
                  : 'Try another filter, or clear the ones you set.'}
          </p>
        </section>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="panel" aria-labelledby={`tg-${g.key}`}>
            <div className="panelHead">
              <h2 id={`tg-${g.key}`} className={g.alert ? 'errorText' : undefined}>
                {g.label}
              </h2>
              <span className="label">
                {g.tasks.length} {g.tasks.length === 1 ? 'task' : 'tasks'}
              </span>
            </div>
            <ul>
              {g.tasks.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
