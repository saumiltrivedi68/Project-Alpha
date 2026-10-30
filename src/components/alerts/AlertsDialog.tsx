'use client';

import { useMemo, useState } from 'react';
import type { AlertKind, AppNotification } from '@/lib/alerts';
import { readableTasks } from '@/lib/views';
import { useEdit } from '../edit/EditContext';
import { FormError, Modal } from '../edit/Modal';
import { Icon } from '../Icon';
import { ActivityFeed } from './ActivityFeed';
import type { PushState } from './useAlerts';

const KIND_LABEL: Record<AlertKind, string> = {
  due_soon: 'Due tomorrow',
  overdue: 'Overdue',
  escalated: 'Escalated',
  blocked: 'Blocked',
  mention: 'Mention',
  summary: 'Summary',
  request: 'Request',
  message: 'Message',
};

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

const PUSH_NOTE: Record<PushState, string> = {
  unsupported: 'This browser cannot show alerts when Sangam is closed. Chrome, Edge and Firefox on a laptop or Android phone can.',
  'needs-install':
    'On an iPhone or iPad, add Sangam to your home screen first: tap Share, then “Add to Home Screen”, then open Sangam from there and come back here.',
  'not-configured': 'Phone alerts are not set up for this copy of Sangam yet. The person who runs it needs to add the push keys (see SETUP.md).',
  blocked: 'You blocked alerts for this site. To allow them, open the site settings in your browser (the icon left of the address) and allow notifications.',
  off: 'This device does not get alerts yet.',
  on: 'This device gets alerts, even when Sangam is closed.',
};

/** When an alert was made, on the space's clock, so a team spread across places sees the same time. */
function when(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone });
  } catch {
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
}

/** The bell's dialog: what needs this person's attention, and how they want to hear about it. */
export function AlertsDialog({ onClose }: { onClose: () => void }) {
  const { snapshot, alerts, open, notify } = useEdit();
  const readable = useMemo(() => new Set(readableTasks(snapshot).map((t) => t.id)), [snapshot]);
  const [prefs, setPrefs] = useState(alerts.prefs);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'alerts' | 'activity'>('alerts');
  const unreadIds = alerts.list.filter((n) => !n.readAt).map((n) => n.id);

  function follow(n: AppNotification) {
    alerts.markRead([n.id]);
    if (n.taskId && readable.has(n.taskId)) return open({ kind: 'task', taskId: n.taskId });
    onClose();
    window.location.hash = n.kind === 'mention' || n.kind === 'message' ? 'chats' : 'my-day';
    // A request's task may be hidden from the tree, but its answer buttons are on My day.
  }

  async function save() {
    setBusy(true);
    const result = await alerts.savePrefs(prefs);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    notify('Alert settings saved');
  }

  async function togglePush(on: boolean) {
    setBusy(true);
    const result = await alerts.setPush(on);
    setBusy(false);
    setError(result.ok ? null : result.error);
    if (result.ok) notify(on ? 'Alerts turned on for this device' : 'Alerts turned off for this device');
  }

  return (
    <Modal title={tab === 'alerts' ? 'Alerts' : 'Activity'} eyebrow={snapshot.space.name} onClose={onClose} wide>
      <div className="dialogTabs" role="tablist" aria-label="Alerts or activity">
        <button type="button" role="tab" aria-selected={tab === 'alerts'} onClick={() => setTab('alerts')}>
          For you{alerts.unread ? ` · ${alerts.unread}` : ''}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'activity'} onClick={() => setTab('activity')}>
          Activity
        </button>
      </div>
      {tab === 'activity' && <ActivityFeed />}
      {tab === 'alerts' && (
      <>
      <section className="alertsSection" aria-labelledby="alerts-list">
        <div className="fieldHead">
          <h3 id="alerts-list" className="label">
            {alerts.unread ? `${alerts.unread} unread` : 'All read'}
          </h3>
          {unreadIds.length > 0 && (
            <button type="button" className="button small secondary" onClick={() => alerts.markRead(unreadIds)}>
              <Icon name="check" size={16} />
              Mark all read
            </button>
          )}
        </div>
        {alerts.loadError && <p className="formError">{alerts.loadError}</p>}
        {alerts.list.length === 0 ? (
          <p className="muted">Nothing yet. Sangam checks every hour for tasks due tomorrow, overdue or blocked, and tells you here when someone mentions you.</p>
        ) : (
          <ul className="alertList">
            {alerts.list.map((n) => (
              <li key={n.id} className={n.readAt ? 'read' : 'unread'}>
                <button type="button" onClick={() => follow(n)}>
                  <span className={`alertKind ${n.kind}`}>
                    <i aria-hidden="true" />
                    {KIND_LABEL[n.kind]}
                  </span>
                  <span className="alertText">
                    <b>{n.title}</b>
                    {n.body && <span>{n.body}</span>}
                  </span>
                  <span className="alertMeta">
                    {!n.readAt && <span className="newTag">New</span>}
                    <span className="mono">{when(n.createdAt, snapshot.space.timezone)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {snapshot.demo && <p className="hint">In the sample, alerts are worked out from the sample tasks for whoever you are viewing as.</p>}
      </section>

      <section className="alertsSection" aria-labelledby="alerts-settings">
        <h3 id="alerts-settings" className="label">
          How you hear about them
        </h3>
        <label className="check">
          <input type="checkbox" checked={prefs.emailEnabled} onChange={(e) => setPrefs({ ...prefs, emailEnabled: e.target.checked })} />
          <span>
            <b>Email</b>
            One email listing what is new, at most once an hour, to the address you signed in with.
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={prefs.pushEnabled} onChange={(e) => setPrefs({ ...prefs, pushEnabled: e.target.checked })} />
          <span>
            <b>Phone and laptop alerts</b>
            Sent to every device you turn on below.
          </span>
        </label>
        <div className="pushRow">
          <p className="hint">{PUSH_NOTE[alerts.push]}</p>
          {(alerts.push === 'off' || alerts.push === 'on') && (
            <button type="button" className="button small secondary" disabled={busy} onClick={() => togglePush(alerts.push === 'off')}>
              <Icon name="bell" size={16} />
              {alerts.push === 'off' ? 'Turn on for this device' : 'Turn off for this device'}
            </button>
          )}
        </div>
        <div className="fieldRow">
          <label className="field">
            <span className="label">Quiet from</span>
            <select value={prefs.quietStart} onChange={(e) => setPrefs({ ...prefs, quietStart: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Until</span>
            <select value={prefs.quietEnd} onChange={(e) => setPrefs({ ...prefs, quietEnd: Number(e.target.value) })}>
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="hint">
          No email or phone alert is sent in quiet hours ({snapshot.space.timezone} time); they wait until it ends. Pick the same hour twice for no quiet hours.
        </p>
        <p className="hint">
          <b>WhatsApp alerts are not built.</b> Sending them needs a paid WhatsApp Business account and Meta’s approval of every message template.
        </p>
        <FormError error={error} />
        <div className="buttonRow">
          <button type="button" className="button" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save alert settings'}
          </button>
        </div>
      </section>
      </>
      )}
    </Modal>
  );
}
