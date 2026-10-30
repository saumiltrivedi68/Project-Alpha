import { daysUntil } from './health';
import { isAncestor } from './permissions';
import type { SpaceSnapshot } from './snapshot';

/*
 * Alerts. The database's generate_alerts() decides what to tell whom (see
 * 0005_alerts.sql); this file plans delivery for /api/alerts/deliver, and
 * builds the same alerts for the demo, which has no database.
 */

export type AlertKind = 'due_soon' | 'overdue' | 'escalated' | 'blocked' | 'mention' | 'summary' | 'request' | 'message';

export interface AppNotification {
  id: string;
  kind: AlertKind;
  title: string;
  body: string | null;
  taskId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface AlertPrefs {
  emailEnabled: boolean;
  pushEnabled: boolean;
  quietStart: number;
  quietEnd: number;
}

export const DEFAULT_PREFS: AlertPrefs = { emailEnabled: true, pushEnabled: true, quietStart: 22, quietEnd: 7 };

/** One row from alerts_to_deliver(). */
export interface DeliveryRow {
  notification_id: string;
  user_id: string;
  email: string | null;
  title: string;
  body: string | null;
  kind: string;
  space_id: string;
  task_id: string | null;
  created_at: string;
  push_due: boolean;
  email_due: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
  quiet_start: number;
  quiet_end: number;
  timezone: string;
}

export interface PushSub {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The hour of the day (0 to 23) at `when` in a time zone. */
export function localHour(when: Date, timeZone: string): number {
  const hour = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(when);
  return Number(hour) % 24;
}

/** True inside quiet hours. 22 to 7 wraps past midnight; equal start and end means no quiet hours. */
export function isQuiet(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export interface DeliveryPlan {
  pushes: { sub: PushSub; title: string; body: string; url: string; ids: string[] }[];
  emails: { to: string; subject: string; text: string; html: string; ids: string[] }[];
  /** Marked as handled without sending: the person turned that channel off or has no device. */
  skippedPush: string[];
  skippedEmail: string[];
  /** Left for a later run because of quiet hours. */
  held: string[];
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Decides what to push and email now. Each person gets at most a few pushes per
 * run (the rest folded into one), and one email digest listing everything new.
 */
export function planDelivery(rows: DeliveryRow[], subs: PushSub[], now: Date, appUrl: string): DeliveryPlan {
  const plan: DeliveryPlan = { pushes: [], emails: [], skippedPush: [], skippedEmail: [], held: [] };
  const byUser = new Map<string, DeliveryRow[]>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);

  for (const [userId, list] of byUser) {
    const first = list[0];
    if (isQuiet(localHour(now, first.timezone), first.quiet_start, first.quiet_end)) {
      plan.held.push(...list.map((r) => r.notification_id));
      continue;
    }
    const link = (r: DeliveryRow) => `${appUrl}/spaces/${r.space_id}#my-day`;

    const toPush = list.filter((r) => r.push_due);
    const devices = subs.filter((s) => s.user_id === userId);
    if (!first.push_enabled || devices.length === 0) {
      plan.skippedPush.push(...toPush.map((r) => r.notification_id));
    } else if (toPush.length > 0) {
      const shown = toPush.length > 3 ? [] : toPush;
      const messages = shown.length
        ? shown.map((r) => ({ title: r.title, body: r.body ?? '', url: link(r), ids: [r.notification_id] }))
        : [{ title: `${toPush.length} new alerts in Sangam`, body: toPush.slice(0, 3).map((r) => r.title).join(' · '), url: link(toPush[0]), ids: toPush.map((r) => r.notification_id) }];
      for (const sub of devices) for (const m of messages) plan.pushes.push({ sub, ...m });
    }

    const toEmail = list.filter((r) => r.email_due);
    if (!first.email_enabled || !first.email) {
      plan.skippedEmail.push(...toEmail.map((r) => r.notification_id));
    } else if (toEmail.length > 0) {
      const subject = toEmail.length === 1 ? toEmail[0].title : `${toEmail.length} things need your attention in Sangam`;
      const text = [
        ...toEmail.map((r) => `- ${r.title}${r.body ? `\n  ${r.body}` : ''}`),
        '',
        `Open Sangam: ${link(toEmail[0])}`,
        '',
        'You get these because alerts are on in Sangam. Turn email off under Alerts in the app.',
      ].join('\n');
      const html = [
        '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#111518">',
        '<ul style="padding-left:18px">',
        ...toEmail.map((r) => `<li><b>${escapeHtml(r.title)}</b>${r.body ? `<br>${escapeHtml(r.body)}` : ''}</li>`),
        '</ul>',
        `<p><a href="${escapeHtml(link(toEmail[0]))}">Open Sangam</a></p>`,
        '<p style="color:#56626a;font-size:12px">You get these because alerts are on in Sangam. Turn email off under Alerts in the app.</p>',
        '</div>',
      ].join('');
      plan.emails.push({ to: first.email, subject, text, html, ids: toEmail.map((r) => r.notification_id) });
    }
  }
  return plan;
}

// ---------------------------------------------------------------- the demo

/**
 * The alerts the hourly job would have written for the person viewing the demo,
 * by the same rules as generate_alerts(). The demo has no "last touched" time,
 * so every overdue task counts as untouched.
 */
export function demoAlerts(s: SpaceSnapshot, now: string): AppNotification[] {
  const out: AppNotification[] = [];
  const me = s.me;
  const name = (id: string | null) => s.members.find((m) => m.id === id)?.name ?? 'Someone';
  const add = (id: string, kind: AlertKind, title: string, body: string | null, taskId: string | null) =>
    out.push({ id, kind, title, body, taskId, createdAt: now, readAt: null });

  for (const t of s.tasks) {
    if (t.status === 'done' || !t.ownerMemberId || !t.dueAt) continue;
    const left = daysUntil(t.dueAt, s.today);
    const owner = s.members.find((m) => m.id === t.ownerMemberId);
    const isBoss = owner?.parentMemberId === me.id;
    const isCoordinator = me.role === 'coordinator' && me.id !== t.ownerMemberId && !isBoss;
    if (t.ownerMemberId === me.id && left === 1) add(`due:${t.id}`, 'due_soon', `Due tomorrow: ${t.title}`, null, t.id);
    if (t.ownerMemberId === me.id && left < 0) add(`overdue:${t.id}`, 'overdue', `Overdue: ${t.title}`, `It was due ${-left} ${left === -1 ? 'day' : 'days'} ago.`, t.id);
    if (isBoss && left <= -2) add(`boss:${t.id}`, 'escalated', `Overdue in your team: ${t.title}`, `${name(t.ownerMemberId)}'s task has not been touched since it was due.`, t.id);
    if (isCoordinator && left <= -4) add(`coord:${t.id}`, 'escalated', `Still overdue: ${t.title}`, `Untouched for ${-left} days.`, t.id);
  }
  // Requests: the asker's direct boss is asked; the asker hears the answer.
  const title = (taskId: string) => s.tasks.find((t) => t.id === taskId)?.title ?? 'a task';
  const ASKS = { extension: 'asks for more time', help: 'asks for help', handover: 'asks to hand over' } as const;
  for (const r of s.requests) {
    const asker = s.members.find((m) => m.id === r.fromMemberId);
    if (r.status === 'pending' && asker?.parentMemberId === me.id) {
      add(`request:${r.id}`, 'request', `${name(r.fromMemberId)} ${ASKS[r.kind]}: ${title(r.taskId)}`, r.note, r.taskId);
    }
    if ((r.status === 'approved' || r.status === 'declined') && r.fromMemberId === me.id) {
      add(`answer:${r.id}`, 'request', `${r.status === 'approved' ? 'Approved' : 'Declined'}: ${title(r.taskId)}`, r.decisionNote, r.taskId);
    }
  }
  if (['coordinator', 'head', 'sub_head'].includes(me.role)) {
    const mine = s.tasks.filter(
      (t) => t.status !== 'done' && t.ownerMemberId && (t.ownerMemberId === me.id || isAncestor(s.members, me.id, t.ownerMemberId)),
    );
    const overdue = mine.filter((t) => t.dueAt && daysUntil(t.dueAt, s.today) < 0).length;
    const blocked = mine.filter((t) => t.status === 'blocked').length;
    const soon = mine.filter((t) => t.dueAt && daysUntil(t.dueAt, s.today) >= 0 && daysUntil(t.dueAt, s.today) <= 2).length;
    const parts = [overdue && `${overdue} overdue`, blocked && `${blocked} blocked`, soon && `${soon} due in the next 2 days`].filter(Boolean);
    if (parts.length) add(`summary:${me.id}`, 'summary', 'Today in your team', `${parts.join(', ')}.`, null);
  }
  return out;
}
