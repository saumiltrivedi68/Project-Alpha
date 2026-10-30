import { daysUntil } from './health';

export function dueLabel(dueAt: string | null, today: string): string {
  if (!dueAt) return 'No due date';
  const left = daysUntil(dueAt, today);
  if (left < -1) return `Overdue by ${-left} days`;
  if (left === -1) return 'Overdue by 1 day';
  if (left === 0) return 'Due today';
  if (left === 1) return 'Due tomorrow';
  return `Due in ${left} days`;
}

/** "T-47 days", "Event day", or null when there is no date or it has passed. */
export function countdownLabel(eventDate: string | null, today: string): string | null {
  if (!eventDate) return null;
  const left = daysUntil(eventDate, today);
  if (left < 0) return null;
  if (left === 0) return 'Event day';
  return `T-${left} ${left === 1 ? 'day' : 'days'}`;
}

/** Compact due date for dense rows: "-3d", "today", "+2d". Pair it with dueLabel for screen readers. */
export function dueShort(dueAt: string | null, today: string): string {
  if (!dueAt) return '—';
  const left = daysUntil(dueAt, today);
  if (left === 0) return 'today';
  return left < 0 ? `−${-left}d` : `+${left}d`;
}
