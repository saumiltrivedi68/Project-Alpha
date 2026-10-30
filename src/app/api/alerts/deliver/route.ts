import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import webpush from 'web-push';
import { type DeliveryRow, planDelivery, type PushSub } from '@/lib/alerts';
import { emailConfigured, sendEmail } from '@/lib/email';

/*
 * Sends due alerts by phone push and email. Called every hour by the database
 * (pg_cron and pg_net, see docs/SETUP.md) with the shared ALERTS_SECRET.
 * In-app alerts need nothing from here: the database writes them directly.
 */

export const dynamic = 'force-dynamic';

function authorised(request: NextRequest): boolean {
  const secret = process.env.ALERTS_SECRET;
  const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!secret || secret.length < 32) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!authorised(request)) return NextResponse.json({ error: 'not allowed' }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: 'Supabase service key is not set' }, { status: 500 });

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const due = await supabase.rpc('alerts_to_deliver');
  if (due.error) return NextResponse.json({ error: 'could not read alerts' }, { status: 500 });
  const rows = (due.data ?? []) as DeliveryRow[];
  if (rows.length === 0) return NextResponse.json({ pushed: 0, emailed: 0, held: 0 });

  const users = [...new Set(rows.map((r) => r.user_id))];
  const subs = await supabase.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', users);
  const appUrl = process.env.APP_URL ?? request.nextUrl.origin;
  const plan = planDelivery(rows, (subs.data ?? []) as PushSub[], new Date(), appUrl);

  // Phone push.
  const pushed = new Set<string>();
  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  if (vapidPublic && vapidPrivate) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:alerts@example.org', vapidPublic, vapidPrivate);
    const gone: string[] = [];
    await Promise.all(
      plan.pushes.map(async (p) => {
        try {
          await webpush.sendNotification(
            { endpoint: p.sub.endpoint, keys: { p256dh: p.sub.p256dh, auth: p.sub.auth } },
            JSON.stringify({ title: p.title, body: p.body, url: p.url }),
            { TTL: 6 * 60 * 60 },
          );
          p.ids.forEach((id) => pushed.add(id));
        } catch (error) {
          // The device unsubscribed or the browser dropped it: forget it.
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.push(p.sub.id);
        }
      }),
    );
    if (gone.length) await supabase.from('push_subscriptions').delete().in('id', gone);
  }

  // Email, one digest per person.
  const emailed = new Set<string>();
  if (emailConfigured()) {
    for (const e of plan.emails) {
      try {
        if (await sendEmail(e)) e.ids.forEach((id) => emailed.add(id));
      } catch {
        // Left unsent; the next run tries again.
      }
    }
  }

  await supabase.rpc('mark_delivered', {
    p_pushed: [...pushed, ...plan.skippedPush],
    p_emailed: [...emailed, ...plan.skippedEmail],
  });
  return NextResponse.json({ pushed: pushed.size, emailed: emailed.size, held: plan.held.length });
}
