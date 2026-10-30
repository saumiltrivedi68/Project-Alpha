'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type AlertPrefs, type AppNotification, DEFAULT_PREFS, demoAlerts } from '@/lib/alerts';
import type { EditOutcome } from '@/lib/edits';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { createClient } from '@/lib/supabase/client';

/** Whether this browser can get phone alerts, and whether this device is signed up for them. */
export type PushState = 'unsupported' | 'needs-install' | 'not-configured' | 'blocked' | 'off' | 'on';

export interface AlertsApi {
  list: AppNotification[];
  unread: number;
  loadError: string | null;
  markRead(ids: string[]): void;
  prefs: AlertPrefs;
  savePrefs(prefs: AlertPrefs): Promise<EditOutcome>;
  push: PushState;
  setPush(on: boolean): Promise<EditOutcome>;
}

const OFFLINE: EditOutcome = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '';

type Row = Record<string, any>;
const toNotification = (n: Row): AppNotification => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  taskId: n.task_id,
  createdAt: n.created_at,
  readAt: n.read_at,
});

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** iPhones and iPads only allow push for an app added to the home screen. */
function isAppleMobile(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

async function detectPush(): Promise<{ state: PushState; sub: PushSubscription | null }> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { state: isAppleMobile() && !isInstalled() ? 'needs-install' : 'unsupported', sub: null };
  }
  if (!VAPID) return { state: 'not-configured', sub: null };
  if (Notification.permission === 'denied') return { state: 'blocked', sub: null };
  const reg = await navigator.serviceWorker.register('/sw.js');
  const sub = await reg.pushManager.getSubscription();
  return { state: sub ? 'on' : 'off', sub };
}

/** Alerts for the person viewing a space: live from Supabase, or worked out from the sample data in the demo. */
export function useAlerts(snapshot: SpaceSnapshot): AlertsApi {
  const demo = snapshot.demo;
  const spaceId = snapshot.space.id;
  const meId = snapshot.me.id;
  const [rows, setRows] = useState<AppNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<AlertPrefs>(DEFAULT_PREFS);
  const [push, setPushState] = useState<PushState>('unsupported');
  const subRef = useRef<PushSubscription | null>(null);

  // The demo works its alerts out again whenever the sample data or the viewer changes.
  const demoList = useMemo(() => (demo ? demoAlerts(snapshot, `${snapshot.today}T07:00:00+05:30`) : []), [demo, snapshot]);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [n, p] = await Promise.all([
      supabase
        .from('notifications')
        .select('id, kind, title, body, task_id, created_at, read_at')
        .eq('space_id', spaceId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('alert_prefs').select('email_enabled, push_enabled, quiet_start, quiet_end').eq('member_id', meId).maybeSingle(),
    ]);
    if (n.error) return setLoadError('Alerts could not be loaded. Refresh to try again.');
    setLoadError(null);
    setRows((n.data ?? []).map(toNotification));
    if (p.data) {
      setPrefs({ emailEnabled: p.data.email_enabled, pushEnabled: p.data.push_enabled, quietStart: p.data.quiet_start, quietEnd: p.data.quiet_end });
    }
  }, [spaceId, meId]);

  useEffect(() => {
    if (demo) return;
    void load();
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = supabase
      .channel(`alerts-${meId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `member_id=eq.${meId}` }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => void load(), 250);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [demo, load, meId]);

  useEffect(() => {
    let live = true;
    detectPush()
      .then(({ state, sub }) => {
        if (!live) return;
        subRef.current = sub;
        setPushState(state);
      })
      .catch(() => live && setPushState('unsupported'));
    return () => {
      live = false;
    };
  }, []);

  const list = useMemo(
    () => (demo ? demoList.map((n) => (readIds.has(n.id) ? { ...n, readAt: n.createdAt } : n)) : rows),
    [demo, demoList, readIds, rows],
  );
  const unread = list.filter((n) => !n.readAt).length;

  const markRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      if (demo) {
        setReadIds((prev) => new Set([...prev, ...ids]));
        return;
      }
      const at = new Date().toISOString();
      setRows((prev) => prev.map((n) => (ids.includes(n.id) && !n.readAt ? { ...n, readAt: at } : n)));
      void createClient().from('notifications').update({ read_at: at }).in('id', ids).is('read_at', null);
    },
    [demo],
  );

  const savePrefs = useCallback(
    async (next: AlertPrefs): Promise<EditOutcome> => {
      if (demo) {
        setPrefs(next);
        return { ok: true };
      }
      try {
        const { error } = await createClient()
          .from('alert_prefs')
          .upsert({
            member_id: meId,
            space_id: spaceId,
            email_enabled: next.emailEnabled,
            push_enabled: next.pushEnabled,
            quiet_start: next.quietStart,
            quiet_end: next.quietEnd,
          })
          .select('member_id');
        if (error) return { ok: false, error: 'Your alert settings could not be saved. Try again.' };
        setPrefs(next);
        return { ok: true };
      } catch {
        return OFFLINE;
      }
    },
    [demo, meId, spaceId],
  );

  const setPush = useCallback(
    async (on: boolean): Promise<EditOutcome> => {
      if (demo) return { ok: false, error: 'Phone alerts work in a real space. The sample data cannot send them.' };
      try {
        const supabase = createClient();
        const reg = await navigator.serviceWorker.register('/sw.js');
        if (!on) {
          const sub = subRef.current ?? (await reg.pushManager.getSubscription());
          if (sub) {
            await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
            await sub.unsubscribe();
          }
          subRef.current = null;
          setPushState('off');
          return { ok: true };
        }
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setPushState(permission === 'denied' ? 'blocked' : 'off');
          return { ok: false, error: 'Alerts were not allowed. You can allow them in your browser’s site settings.' };
        }
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID) });
        const json = sub.toJSON();
        const { data: user } = await supabase.auth.getUser();
        if (!user.user || !json.keys?.p256dh || !json.keys.auth) {
          await sub.unsubscribe();
          return { ok: false, error: 'This device could not be signed up for alerts. Sign in again and retry.' };
        }
        // Drop any earlier sign-up of this device by this person, then record the new one.
        await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        const { error } = await supabase
          .from('push_subscriptions')
          .insert({ user_id: user.user.id, endpoint: sub.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth });
        if (error) {
          await sub.unsubscribe();
          return { ok: false, error: 'This device could not be signed up for alerts. Try again.' };
        }
        subRef.current = sub;
        setPushState('on');
        return { ok: true };
      } catch {
        return { ok: false, error: 'This browser would not turn on alerts. Try again, or use another browser.' };
      }
    },
    [demo],
  );

  return useMemo(
    () => ({ list, unread, loadError, markRead, prefs, savePrefs, push, setPush }),
    [list, unread, loadError, markRead, prefs, savePrefs, push, setPush],
  );
}
