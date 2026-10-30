import { pathTo } from './tree';
import type { Member, Task, TreeNode } from './types';
import { FLAG_LABEL, type LoadGroup } from './workload';

/*
 * CSV export. A cell that starts with = + - @ or a tab or carriage return is
 * read as a formula by spreadsheet apps, which a task title must never be, so
 * those get a leading apostrophe. The byte-order mark makes Excel read UTF-8.
 */

const RISKY = /^[=+\-@\t\r]/;

export function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && RISKY.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const teamPath = (nodes: TreeNode[], id: string) =>
  pathTo(nodes, id)
    .map((n) => n.name)
    .join(' / ');

const STATUS: Record<Task['status'], string> = { todo: 'To do', doing: 'Doing', done: 'Done', blocked: 'Blocked' };

export function tasksCsv(tasks: Task[], nodes: TreeNode[], members: Member[]): string {
  const name = (id: string | null) => (id ? (members.find((m) => m.id === id)?.name ?? '') : '');
  const rows = [...tasks]
    .map((t) => ({ t, team: teamPath(nodes, t.nodeId) }))
    .sort((a, b) => a.team.localeCompare(b.team) || (a.t.dueAt ?? '9999').localeCompare(b.t.dueAt ?? '9999') || a.t.title.localeCompare(b.t.title))
    .map(({ t, team }) => [
      team,
      t.title,
      t.openToClaim ? 'Open board' : name(t.ownerMemberId),
      STATUS[t.status],
      t.dueAt,
      t.size,
      t.blockedReason,
      t.doneAt ? t.doneAt.slice(0, 10) : null,
      t.notes,
    ]);
  return toCsv([['Team', 'Task', 'Owner', 'Status', 'Due', 'Size', 'Blocked because', 'Done on', 'Notes'], ...rows]);
}

export function workloadCsv(groups: LoadGroup[]): string {
  const rows = groups.flatMap((g) =>
    g.people.map((p) => [g.name, p.member.name, p.open, p.points, p.overdue, p.blocked, p.done, ...p.weeks, p.flag ? FLAG_LABEL[p.flag] : '']),
  );
  const weeks = groups[0]?.people[0]?.weeks.map((_, i, all) => (i === all.length - 1 ? 'Done this week' : `Done ${all.length - 1 - i} wk ago`)) ?? [];
  return toCsv([['Team', 'Person', 'Open', 'Load', 'Overdue', 'Blocked', 'Done', ...weeks, 'Note'], ...rows]);
}

/** Starts a download of `text` in the browser. */
export function download(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "antaragni-26-tasks-2026-10-30.csv" */
export function csvName(spaceName: string, what: string, today: string): string {
  const slug = spaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sangam';
  return `${slug}-${what}-${today}.csv`;
}
