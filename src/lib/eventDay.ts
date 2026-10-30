import type { Applied } from './edits';
import { NOT_ALLOWED } from './dbErrors';
import { canEditNode } from './permissions';
import type { SpaceSnapshot } from './snapshot';
import type { Member, RunItem, RunStatus, TreeNode } from './types';
import { isDate, type Result } from './validate';

/*
 * Event day: the run of show and the contact sheet. The rules mirror
 * 0009_event_day.sql for the demo and for showing the right buttons.
 */

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  upcoming: 'Upcoming',
  live: 'Live now',
  done: 'Done',
  delayed: 'Delayed',
  cancelled: 'Cancelled',
};

export const RUN_LIMITS = { title: 200, place: 120, note: 300 } as const;

/** Coordinator for items no team runs; otherwise whoever may edit that team. */
export function canEditRun(me: Member, nodeId: string | null, nodes: TreeNode[]): boolean {
  return nodeId === null ? me.role === 'coordinator' : canEditNode(me, nodeId, nodes);
}

/** Editors, and the person running the item (status and note only). */
export function canSetRunStatus(me: Member, item: RunItem, nodes: TreeNode[]): boolean {
  return canEditRun(me, item.nodeId, nodes) || item.ownerMemberId === me.id;
}

// ---------------------------------------------------------------- time zones

/** Minutes the zone is ahead of UTC at that instant (330 for India). */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return Math.round((asUtc - ms) / 60000);
}

/** "2026-11-22" at "19:30" on the clocks of `timeZone`, as an exact instant (ISO, UTC). */
export function zonedToIso(date: string, time: string, timeZone: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes settle the offset across a daylight-saving change.
  let ms = wall - zoneOffset(wall, timeZone) * 60000;
  ms = wall - zoneOffset(ms, timeZone) * 60000;
  return new Date(ms).toISOString();
}

/** The date (YYYY-MM-DD) and time (HH:MM) of an instant on the clocks of `timeZone`. */
export function isoToZoned(iso: string, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${String(+parts.hour % 24).padStart(2, '0')}:${parts.minute}` };
}

// ---------------------------------------------------------------- input

export interface RunInput {
  title: string;
  place: string | null;
  nodeId: string | null;
  ownerMemberId: string | null;
  startsAt: string;
  endsAt: string | null;
  note: string | null;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Reads the run-of-show form: a date and times on the space's clock. */
export function parseRunInput(raw: unknown, timeZone: string): Result<RunInput> {
  const fail = (error: string): Result<never> => ({ ok: false, error });
  if (typeof raw !== 'object' || raw === null) return fail('Something went wrong with the form. Please refresh and try again.');
  const r = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const title = text(r.title);
  if (!title) return fail('Give the item a name.');
  if (title.length > RUN_LIMITS.title) return fail(`Keep the name under ${RUN_LIMITS.title} characters.`);
  const place = text(r.place) || null;
  if (place && place.length > RUN_LIMITS.place) return fail(`Keep the place under ${RUN_LIMITS.place} characters.`);
  const note = text(r.note) || null;
  if (note && note.length > RUN_LIMITS.note) return fail(`Keep the note under ${RUN_LIMITS.note} characters.`);
  const date = text(r.date);
  if (!isDate(date)) return fail('Pick the day.');
  const start = text(r.start);
  if (!TIME.test(start)) return fail('Pick a start time.');
  const end = text(r.end);
  if (end && !TIME.test(end)) return fail('That end time was not recognised.');
  const startsAt = zonedToIso(date, start, timeZone);
  const endsAt = end ? zonedToIso(date, end, timeZone) : null;
  if (endsAt && endsAt < startsAt) return fail('The end time is before the start time.');
  const nodeId = text(r.nodeId) || null;
  const ownerMemberId = text(r.ownerMemberId) || null;
  if ((nodeId && !ID.test(nodeId)) || (ownerMemberId && !ID.test(ownerMemberId))) return fail('Something went wrong with the form. Please refresh and try again.');
  return { ok: true, value: { title, place, nodeId, ownerMemberId, startsAt, endsAt, note } };
}

export function parsePhone(raw: string): Result<string | null> {
  const phone = raw.trim();
  if (!phone) return { ok: true, value: null };
  return /^\+?[0-9][0-9 ()-]{5,19}$/.test(phone) ? { ok: true, value: phone } : { ok: false, error: 'Enter a phone number using digits, spaces and an optional + at the start.' };
}

// ---------------------------------------------------------------- the day

/** The items on one date (space clock), in time order. */
export function itemsOn(items: RunItem[], date: string, timeZone: string): RunItem[] {
  return items.filter((i) => isoToZoned(i.startsAt, timeZone).date === date).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Dates with items, in order. */
export function runDays(items: RunItem[], timeZone: string): string[] {
  return [...new Set(items.map((i) => isoToZoned(i.startsAt, timeZone).date))].sort();
}

/** What is on at `now` (by status or by clock), and what comes next. */
export function nowAndNext(items: RunItem[], now: string): { on: RunItem[]; next: RunItem | null } {
  const active = items.filter((i) => i.status !== 'cancelled' && i.status !== 'done');
  const on = active.filter((i) => i.status === 'live' || (i.startsAt <= now && (i.endsAt ? i.endsAt > now : false)));
  const next = active.filter((i) => i.startsAt > now && !on.includes(i)).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
  return { on, next };
}

// ---------------------------------------------------------------- demo edits

let counter = 0;
const no = (error: string): Applied => ({ ok: false, error });

export function addRunItem(s: SpaceSnapshot, input: RunInput): Applied {
  if (!canEditRun(s.me, input.nodeId, s.nodes)) return no(NOT_ALLOWED);
  const item: RunItem = { id: `run-new-${(counter += 1)}`, spaceId: s.space.id, status: 'upcoming', ...input };
  return { ok: true, snapshot: { ...s, runOfShow: [...s.runOfShow, item] } };
}

export function updateRunItem(s: SpaceSnapshot, id: string, input: RunInput): Applied {
  const item = s.runOfShow.find((i) => i.id === id);
  if (!item) return no('That item no longer exists.');
  if (!canEditRun(s.me, item.nodeId, s.nodes) || !canEditRun(s.me, input.nodeId, s.nodes)) return no(NOT_ALLOWED);
  return { ok: true, snapshot: { ...s, runOfShow: s.runOfShow.map((i) => (i.id === id ? { ...i, ...input } : i)) } };
}

export function deleteRunItem(s: SpaceSnapshot, id: string): Applied {
  const item = s.runOfShow.find((i) => i.id === id);
  if (!item) return no('That item no longer exists.');
  if (!canEditRun(s.me, item.nodeId, s.nodes)) return no(NOT_ALLOWED);
  return { ok: true, snapshot: { ...s, runOfShow: s.runOfShow.filter((i) => i.id !== id) } };
}

export function setRunStatus(s: SpaceSnapshot, id: string, status: RunStatus, note: string | null): Applied {
  const item = s.runOfShow.find((i) => i.id === id);
  if (!item) return no('That item no longer exists.');
  if (!canSetRunStatus(s.me, item, s.nodes)) return no(NOT_ALLOWED);
  if (note && note.length > RUN_LIMITS.note) return no(`Keep the note under ${RUN_LIMITS.note} characters.`);
  return { ok: true, snapshot: { ...s, runOfShow: s.runOfShow.map((i) => (i.id === id ? { ...i, status, note } : i)) } };
}

export function setMyPhone(s: SpaceSnapshot, phone: string | null): Applied {
  const me = { ...s.me, phone };
  return { ok: true, snapshot: { ...s, me, members: s.members.map((m) => (m.id === me.id ? me : m)) } };
}
