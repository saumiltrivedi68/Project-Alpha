'use client';

import { useMemo, useState } from 'react';
import { dueShort } from '@/lib/format';
import type { Task } from '@/lib/types';
import { FLAG_HINT, FLAG_LABEL, HISTORY_WEEKS, type LoadGroup, type PersonLoad, SIZE_POINTS, workload } from '@/lib/workload';
import { csvName, download, workloadCsv } from '@/lib/csv';
import { useEdit } from './edit/EditContext';
import { ROLE_LABEL } from './edit/labels';
import { Icon } from './Icon';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Weeks({ weeks, max }: { weeks: number[]; max: number }) {
  const total = weeks.reduce((a, b) => a + b, 0);
  return (
    <span className="weeks" role="img" aria-label={`Finished per week, oldest first: ${weeks.join(', ')}`}>
      <span className="weekBars" aria-hidden="true">
        {weeks.map((w, i) => (
          <i key={i} title={`${w} finished`} style={{ height: `${max ? Math.max(w ? 18 : 0, (100 * w) / max) : 0}%` }} className={w ? '' : 'zero'} />
        ))}
      </span>
      <span className="mono weekTotal">{total}</span>
    </span>
  );
}

function OpenTasks({ tasks, today }: { tasks: Task[]; today: string }) {
  const { open } = useEdit();
  if (tasks.length === 0) return <p className="muted">No open tasks. Someone to ask first when new work comes in.</p>;
  return (
    <ul className="loadTasks">
      {tasks.map((t) => (
        <li key={t.id}>
          <button type="button" onClick={() => open({ kind: 'task', taskId: t.id })}>
            <span className="t">{t.title}</span>
            <span className="mono size" title="Size">
              {t.size}
            </span>
            <span className={`mono due${t.status === 'blocked' ? ' blocked' : ''}`}>
              {t.status === 'blocked' ? 'blocked' : t.dueAt ? dueShort(t.dueAt, today) : 'no date'}
            </span>
            <Icon name="chevR" size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function PersonRow({ p, group, maxPoints, maxWeek, today }: { p: PersonLoad; group: LoadGroup; maxPoints: number; maxWeek: number; today: string }) {
  const [expanded, setExpanded] = useState(false);
  const id = `load-${p.member.id}`;
  return (
    <li className={`loadRow${p.flag ? ` flag-${p.flag}` : ''}`}>
      <button type="button" className="loadMain" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
        <span className="who">
          <b>{p.member.name}</b>
          <span className="role">{ROLE_LABEL[p.member.role]}</span>
        </span>
        <span className="num open">
          <b className="mono">{p.open}</b>
          <span className="label">open</span>
        </span>
        <span className="bar" aria-label={`Load ${p.points}, team average ${fmt(group.average)}`} role="img">
          <span className="track">
            <i style={{ width: `${maxPoints ? (100 * p.points) / maxPoints : 0}%` }} />
            <em style={{ left: `${maxPoints ? (100 * group.average) / maxPoints : 0}%` }} title={`Team average ${fmt(group.average)}`} />
          </span>
          <b className="mono">{p.points}</b>
        </span>
        <span className={`num c-overdue${p.overdue ? ' warn' : ''}`}>
          <b className="mono">{p.overdue}</b>
          <span className="label">overdue</span>
        </span>
        <span className={`num c-blocked${p.blocked ? ' bad' : ''}`}>
          <b className="mono">{p.blocked}</b>
          <span className="label">blocked</span>
        </span>
        <span className="num c-done">
          <b className="mono">{p.done}</b>
          <span className="label">done</span>
        </span>
        <Weeks weeks={p.weeks} max={maxWeek} />
        <span className="flag" title={p.flag ? FLAG_HINT[p.flag] : undefined}>
          {p.flag && (
            <>
              <i aria-hidden="true" />
              {FLAG_LABEL[p.flag]}
            </>
          )}
        </span>
        <Icon name={expanded ? 'chevD' : 'chevR'} size={18} />
      </button>
      {expanded && (
        <div className="loadDetail" id={id}>
          {p.flag && <p className="hint">{FLAG_HINT[p.flag]}</p>}
          <OpenTasks tasks={p.openTasks} today={today} />
        </div>
      )}
    </li>
  );
}

/** Who carries how much, for a head sharing work out. Coordinators, heads and sub-heads only. */
export function WorkloadView({ tasks }: { tasks: Task[] }) {
  const { snapshot } = useEdit();
  const { me, members, nodes, today } = snapshot;
  const groups = useMemo(() => workload(me, members, nodes, tasks, today), [me, members, nodes, tasks, today]);
  const flagged = groups.flatMap((g) => g.people).filter((p) => p.flag).length;

  return (
    <div className="workload">
      <section className="loadIntro">
        <p>
          Use this to share work out evenly: who could take something on, and who needs help. It counts only tasks in Sangam that you can see, not the
          work people do elsewhere, so talk to someone before reading much into their numbers.
        </p>
        <p className="hint">
          <b>Load</b> counts open tasks by size: small {SIZE_POINTS.S}, medium {SIZE_POINTS.M}, large {SIZE_POINTS.L}. The line on each bar is the team
          average. Bars on the right show tasks finished in each of the last {HISTORY_WEEKS} weeks. People are compared only within their own team, and
          only in teams of three or more.
        </p>
        <div className="buttonRow">
          <button type="button" className="button small secondary" onClick={() => download(csvName(snapshot.space.name, 'workload', today), workloadCsv(groups))}>
            <Icon name="download" size={16} />
            Export CSV
          </button>
        </div>
        <p className="mono loadSummary">
          {flagged === 0 ? 'Nothing stands out right now.' : `${flagged} ${flagged === 1 ? 'person stands' : 'people stand'} out. Tap anyone to see their open tasks.`}
        </p>
      </section>
      {groups.map((g) => {
        const maxPoints = Math.max(1, ...g.people.map((p) => p.points), g.average);
        const maxWeek = Math.max(1, ...g.people.flatMap((p) => p.weeks));
        return (
          <section key={g.id ?? 'none'} className="loadGroup" aria-labelledby={`group-${g.id ?? 'none'}`}>
            <div className="loadHead">
              <h3 id={`group-${g.id ?? 'none'}`}>{g.name}</h3>
              <span className="mono">
                {g.people.length} {g.people.length === 1 ? 'person' : 'people'} · average load {fmt(g.average)}
              </span>
            </div>
            <div className="loadCols" aria-hidden="true">
              <span>Person</span>
              <span>Open</span>
              <span>Load</span>
              <span>Overdue</span>
              <span>Blocked</span>
              <span>Done</span>
              <span>Last {HISTORY_WEEKS} weeks</span>
              <span>Note</span>
            </div>
            <ul className="loadList">
              {g.people.map((p) => (
                <PersonRow key={p.member.id} p={p} group={g} maxPoints={maxPoints} maxWeek={maxWeek} today={today} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
