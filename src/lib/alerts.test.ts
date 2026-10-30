import { afterEach, describe, expect, it, vi } from 'vitest';
import { type DeliveryRow, demoAlerts, isQuiet, localHour, planDelivery, type PushSub } from './alerts';
import { demoSnapshot } from './demo';
import { parseFrom, sendEmail } from './email';

const row = (over: Partial<DeliveryRow> = {}): DeliveryRow => ({
  notification_id: 'n1',
  user_id: 'u1',
  email: 'pooja@example.com',
  title: 'Overdue: Barricades for OAT front row',
  body: 'It was due on 9 Nov.',
  kind: 'overdue',
  space_id: 's1',
  task_id: 't1',
  created_at: '2026-11-10T06:00:00Z',
  push_due: true,
  email_due: true,
  push_enabled: true,
  email_enabled: true,
  quiet_start: 22,
  quiet_end: 7,
  timezone: 'Asia/Kolkata',
  ...over,
});
const sub: PushSub = { id: 'd1', user_id: 'u1', endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' };
const NOON_IST = new Date('2026-11-10T06:30:00Z');
const NIGHT_IST = new Date('2026-11-10T18:30:00Z'); // midnight in India

describe('quiet hours', () => {
  it('reads the hour in the space’s time zone', () => {
    expect(localHour(NOON_IST, 'Asia/Kolkata')).toBe(12);
    expect(localHour(NIGHT_IST, 'Asia/Kolkata')).toBe(0);
  });

  it('wraps past midnight and treats equal hours as none', () => {
    expect(isQuiet(23, 22, 7)).toBe(true);
    expect(isQuiet(3, 22, 7)).toBe(true);
    expect(isQuiet(7, 22, 7)).toBe(false);
    expect(isQuiet(14, 13, 15)).toBe(true);
    expect(isQuiet(10, 9, 9)).toBe(false);
  });
});

describe('planDelivery', () => {
  it('pushes and emails at noon, and holds everything at midnight', () => {
    const day = planDelivery([row()], [sub], NOON_IST, 'https://sangam.example');
    expect(day.pushes).toHaveLength(1);
    expect(day.pushes[0]).toMatchObject({ title: 'Overdue: Barricades for OAT front row', url: 'https://sangam.example/spaces/s1#my-day' });
    expect(day.emails).toHaveLength(1);
    const night = planDelivery([row()], [sub], NIGHT_IST, 'https://sangam.example');
    expect(night).toMatchObject({ pushes: [], emails: [], held: ['n1'] });
  });

  it('skips channels the person turned off or has no device for', () => {
    const plan = planDelivery([row({ push_enabled: false, email_enabled: false })], [sub], NOON_IST, 'x');
    expect(plan).toMatchObject({ pushes: [], emails: [], skippedPush: ['n1'], skippedEmail: ['n1'] });
    expect(planDelivery([row()], [], NOON_IST, 'x').skippedPush).toEqual(['n1']);
  });

  it('folds more than three pushes into one, and sends one email digest', () => {
    const rows = ['a', 'b', 'c', 'd'].map((id) => row({ notification_id: id, title: `Alert ${id}` }));
    const plan = planDelivery(rows, [sub], NOON_IST, 'x');
    expect(plan.pushes).toHaveLength(1);
    expect(plan.pushes[0]).toMatchObject({ title: '4 new alerts in Sangam', ids: ['a', 'b', 'c', 'd'] });
    expect(plan.emails).toHaveLength(1);
    expect(plan.emails[0].subject).toBe('4 things need your attention in Sangam');
  });

  it('escapes task text in the email', () => {
    const plan = planDelivery([row({ title: 'Overdue: <script>alert(1)</script>' })], [sub], NOON_IST, 'x');
    expect(plan.emails[0].html).not.toContain('<script>');
    expect(plan.emails[0].html).toContain('&lt;script&gt;');
  });
});

describe('sendEmail', () => {
  afterEach(() => vi.unstubAllEnvs());
  const email = { to: 'pooja@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' };

  it('calls Resend the way its SDK does', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'resend');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'Sangam <alerts@example.org>');
    const fake = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(await sendEmail(email, fake as unknown as typeof fetch)).toBe(true);
    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body as string)).toEqual({ from: 'Sangam <alerts@example.org>', to: 'pooja@example.com', subject: 'Hi', html: '<p>Hello</p>', text: 'Hello' });
  });

  it('calls Brevo the way its SDK does', async () => {
    vi.stubEnv('EMAIL_PROVIDER', 'brevo');
    vi.stubEnv('BREVO_API_KEY', 'xkeysib');
    vi.stubEnv('EMAIL_FROM', 'Sangam <alerts@example.org>');
    const fake = vi.fn(async () => new Response('{}', { status: 201 }));
    expect(await sendEmail(email, fake as unknown as typeof fetch)).toBe(true);
    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect((init.headers as Record<string, string>)['api-key']).toBe('xkeysib');
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { name: 'Sangam', email: 'alerts@example.org' },
      to: [{ email: 'pooja@example.com' }],
      subject: 'Hi',
      htmlContent: '<p>Hello</p>',
      textContent: 'Hello',
    });
  });

  it('reads a sender written with or without a name', () => {
    expect(parseFrom('alerts@example.org')).toEqual({ name: 'Sangam', email: 'alerts@example.org' });
  });
});

describe('demo alerts', () => {
  const snap = demoSnapshot('2026-10-30');
  const as = (id: string) => ({ ...snap, me: snap.members.find((m) => m.id === id)! });

  it('tells an owner about their overdue work', () => {
    const titles = demoAlerts(as('pooja'), 'now').map((n) => n.title);
    expect(titles).toContain('Overdue: Barricades for OAT front row');
    expect(titles.some((t) => t.startsWith('Today in'))).toBe(false);
  });

  it('gives leaders a summary and escalates two-day-old overdue work to the boss', () => {
    const arnav = demoAlerts(as('arnav'), 'now');
    expect(arnav.some((n) => n.kind === 'summary')).toBe(true);
    expect(arnav.map((n) => n.title)).toContain('Overdue in your team: Confirm finalist bands');
  });
});
