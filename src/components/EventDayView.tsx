'use client';

import { type FormEvent, useEffect, useMemo, useState } from 'react';
import * as D from '@/lib/eventDay';
import { countdownLabel } from '@/lib/format';
import { daysUntil, rollUp } from '@/lib/health';
import { indexTree } from '@/lib/tree';
import type { NodeDependency, RunItem, RunStatus, Task, TreeNode } from '@/lib/types';
import { readableTasks, taskExtras } from '@/lib/views';
import { useEdit } from './edit/EditContext';
import { ROLE_LABEL } from './edit/labels';
import { FormError, Modal } from './edit/Modal';
import { Icon } from './Icon';
import { Shape } from './StatusMark';

const HEALTH_WORD = { ok: 'On track', risk: 'At risk', blocked: 'Blocked' } as const;

function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

function RunStatusMark({ status }: { status: RunStatus }) {
  return (
    <span className={`runStatus ${status}`}>
      <i aria-hidden="true" />
      {D.RUN_STATUS_LABEL[status]}
    </span>
  );
}

function RunRow({ item, now, onEdit }: { item: RunItem; now: string | null; onEdit: (id: string) => void }) {
  const { snapshot, editor, notify } = useEdit();
  const { me, members, nodes, space } = snapshot;
  const [error, setError] = useState<string | null>(null);
  const tz = space.timezone;
  const start = D.isoToZoned(item.startsAt, tz).time;
  const end = item.endsAt ? D.isoToZoned(item.endsAt, tz).time : null;
  const team = nodes.find((n) => n.id === item.nodeId)?.name;
  const owner = members.find((m) => m.id === item.ownerMemberId);
  const canStatus = D.canSetRunStatus(me, item, nodes);
  const canEdit = D.canEditRun(me, item.nodeId, nodes);
  const past = now !== null && (item.endsAt ?? item.startsAt) < now && item.status !== 'done' && item.status !== 'cancelled';

  async function set(status: RunStatus) {
    const r = await editor.setRunStatus(item.id, status, item.note);
    setError(r.ok ? null : r.error);
    if (r.ok) notify(`${item.title}: ${D.RUN_STATUS_LABEL[status].toLowerCase()}`);
  }

  return (
    <li className={`runRow ${item.status}`}>
      <span className="mono when">
        {start}
        {end && <small>–{end}</small>}
      </span>
      <div className="what">
        <b>{item.title}</b>
        <span>{[item.place, team, owner && `run by ${owner.id === me.id ? 'you' : owner.name}`].filter(Boolean).join(' · ')}</span>
        {item.note && <span className="note">“{item.note}”</span>}
        {past && <span className="late">Its time has passed and it is not marked done.</span>}
        {error && <span className="errorText">{error}</span>}
      </div>
      <div className="state">
        <RunStatusMark status={item.status} />
        {canStatus && (
          <div className="runButtons">
            {(['live', 'done', 'delayed'] as RunStatus[])
              .filter((st) => st !== item.status)
              .map((st) => (
                <button key={st} type="button" className="button small secondary" onClick={() => void set(st)}>
                  {st === 'live' ? 'Live' : st === 'done' ? 'Done' : 'Delayed'}
                </button>
              ))}
            {canEdit && (
              <button type="button" className="iconButton" onClick={() => onEdit(item.id)}>
                <Icon name="edit" size={16} label={`Edit ${item.title}`} />
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Adding or changing a run-of-show item. */
export function RunItemDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { snapshot, editor, notify } = useEdit();
  const { me, members, nodes, space } = snapshot;
  const item = id ? (snapshot.runOfShow.find((i) => i.id === id) ?? null) : null;
  const tz = space.timezone;
  const start = item ? D.isoToZoned(item.startsAt, tz) : { date: space.eventDate ?? snapshot.today, time: '' };
  const end = item?.endsAt ? D.isoToZoned(item.endsAt, tz).time : '';
  const teams = nodes.filter((n) => D.canEditRun(me, n.id, nodes));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    const r = item ? await editor.updateRunItem(item.id, raw) : await editor.addRunItem(raw);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify(item ? 'Saved' : 'Added to the run of show');
    onClose();
  }

  async function remove() {
    if (!item) return;
    setBusy(true);
    const r = await editor.deleteRunItem(item.id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    notify('Removed from the run of show');
    onClose();
  }

  return (
    <Modal
      title={item ? 'Edit item' : 'Add to the run of show'}
      eyebrow={space.name}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {item && !confirm && (
            <button type="button" className="button quiet" onClick={() => setConfirm(true)}>
              <Icon name="trash" size={18} />
              Remove
            </button>
          )}
          {item && confirm && (
            <button type="button" className="button danger" disabled={busy} onClick={remove}>
              Remove “{item.title}”
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Saving…' : item ? 'Save' : 'Add'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="label">What</span>
        <input name="title" required maxLength={D.RUN_LIMITS.title} defaultValue={item?.title ?? ''} autoFocus={!item} data-autofocus={!item || undefined} placeholder="Line check for Pronite 1" />
      </label>
      <label className="field">
        <span className="label">Where</span>
        <input name="place" maxLength={D.RUN_LIMITS.place} defaultValue={item?.place ?? ''} placeholder="OAT" />
      </label>
      <div className="fieldRow">
        <label className="field">
          <span className="label">Day</span>
          <input type="date" name="date" required defaultValue={start.date} />
        </label>
        <label className="field">
          <span className="label">Starts</span>
          <input type="time" name="start" required defaultValue={start.time} />
        </label>
        <label className="field">
          <span className="label">Ends (optional)</span>
          <input type="time" name="end" defaultValue={end} />
        </label>
      </div>
      <div className="fieldRow">
        <label className="field">
          <span className="label">Team running it</span>
          <select name="nodeId" defaultValue={item?.nodeId ?? (me.role === 'coordinator' ? '' : (teams[0]?.id ?? ''))}>
            {me.role === 'coordinator' && <option value="">No team (the coordinator’s)</option>}
            {teams.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Run by</span>
          <select name="ownerMemberId" defaultValue={item?.ownerMemberId ?? ''}>
            <option value="">Nobody in particular</option>
            {[...members]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span className="label">Note (optional)</span>
        <input name="note" maxLength={D.RUN_LIMITS.note} defaultValue={item?.note ?? ''} />
      </label>
      <p className="hint">Times are on the space’s clock ({tz}). The person running an item can mark it live, done or delayed.</p>
      <FormError error={error} />
    </Modal>
  );
}

function ContactSheet() {
  const { snapshot, editor, notify } = useEdit();
  const { me, members, nodes } = snapshot;
  const [phone, setPhone] = useState(me.phone ?? '');
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const team = (id: string | null) => (id ? nodes.find((n) => n.id === id)?.name : null) ?? '';
  const people = [...members]
    .filter((m) => `${m.name} ${team(m.nodeId)}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => team(a.nodeId).localeCompare(team(b.nodeId)) || a.name.localeCompare(b.name));

  async function save(value: string | null) {
    const parsed = D.parsePhone(value ?? '');
    if (!parsed.ok) return setError(parsed.error);
    const r = await editor.setMyPhone(parsed.value);
    if (!r.ok) return setError(r.error);
    setError(null);
    if (!parsed.value) setPhone('');
    notify(parsed.value ? 'Your number is on the contact sheet' : 'Your number is removed');
  }

  return (
    <section className="panel eventPanel" aria-labelledby="ev-contacts">
      <div className="panelHead">
        <h2 id="ev-contacts">Contact sheet</h2>
        <span className="label">{members.filter((m) => m.phone).length} numbers shared</span>
      </div>
      <div className="sharePhone">
        <label className="field">
          <span className="label">Your number</span>
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" autoComplete="tel" />
        </label>
        <div className="buttonRow">
          <button type="button" className="button small" onClick={() => void save(phone)}>
            {me.phone ? 'Update' : 'Share my number'}
          </button>
          {me.phone && (
            <button type="button" className="button small quiet" onClick={() => void save(null)}>
              Remove
            </button>
          )}
        </div>
        <p className="hint">Shared numbers are visible to everyone in this space, so people can reach you on the day. Only you can add or change yours.</p>
        <FormError error={error} />
      </div>
      <label className="field searchField contactSearch">
        <span className="sr-only">Find a person</span>
        <Icon name="search" size={16} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a person or team" />
      </label>
      <ul className="contacts">
        {people.map((m) => (
          <li key={m.id}>
            <span className="who">
              <b>{m.name}</b>
              <small>{[ROLE_LABEL[m.role], team(m.nodeId)].filter(Boolean).join(' · ')}</small>
            </span>
            {m.phone ? (
              <a className="button small secondary" href={`tel:${m.phone.replace(/[^\d+]/g, '')}`}>
                <span className="mono">{m.phone}</span>
              </a>
            ) : (
              <span className="muted noPhone">not shared</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Event day: countdown, live status board, run of show, checklists and the contact sheet. */
export function EventDayView({ nodes, tasks, deps, onEdit }: { nodes: TreeNode[]; tasks: Task[]; deps: NodeDependency[]; onEdit: (id: string | null) => void }) {
  const { snapshot, open } = useEdit();
  const { space, today, me } = snapshot;
  const tz = space.timezone;
  const [preview, setPreview] = useState(false);
  const days = D.runDays(snapshot.runOfShow, tz);
  const [chosen, setChosen] = useState<string | null>(null);
  const day = chosen ?? (days.includes(today) ? today : (space.eventDate && days.includes(space.eventDate) ? space.eventDate : (days[0] ?? space.eventDate ?? today)));
  const items = D.itemsOn(snapshot.runOfShow, day, tz);
  // On the day itself, "now" is the real time; the demo can preview the evening of event day.
  const now = preview && space.eventDate ? D.zonedToIso(space.eventDate, '17:30', tz) : day === today ? new Date().toISOString() : null;
  const { on, next } = now ? D.nowAndNext(items, now) : { on: [], next: null };
  const summaries = useMemo(() => rollUp(nodes, tasks, deps, today), [nodes, tasks, deps, today]);
  const roots = useMemo(() => indexTree(nodes).roots, [nodes]);
  const countdown = countdownLabel(space.eventDate, today);
  const left = space.eventDate ? daysUntil(space.eventDate, today) : null;
  const canAdd = me.role === 'coordinator' || nodes.some((n) => D.canEditRun(me, n.id, nodes));

  // Unfinished tasks with checklists due by the event.
  const checklists = useMemo(
    () =>
      readableTasks(snapshot)
        .filter((t) => t.status !== 'done' && (!space.eventDate || !t.dueAt || t.dueAt <= space.eventDate))
        .map((t) => ({ t, x: taskExtras(snapshot, t.id) }))
        .filter(({ x }) => x.items > 0)
        .sort((a, b) => (a.t.dueAt ?? '9999').localeCompare(b.t.dueAt ?? '9999')),
    [snapshot, space.eventDate],
  );

  const nowIndex = now ? items.findIndex((i) => i.startsAt > now) : -1;

  // Stamped when the page is printed, so a sheet on the wall says how old it is.
  const [printedAt, setPrintedAt] = useState('');
  useEffect(() => {
    const stamp = () => setPrintedAt(new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }));
    window.addEventListener('beforeprint', stamp);
    return () => window.removeEventListener('beforeprint', stamp);
  }, [tz]);

  return (
    <div className="eventDay">
      <div className="printOnly printHead">
        <b>{space.name}</b>
        <span>
          Event day sheet{space.eventDate ? ` for ${longDate(space.eventDate)}` : ''}
          {printedAt && ` · printed ${printedAt}`}
        </span>
      </div>
      <section className="eventTop" aria-label="Countdown">
        <div className="bigCount">
          <span className="label">{space.eventDate ? longDate(space.eventDate) : 'No event date set'}</span>
          <b>{countdown ? countdown.replace('T-', 'T−') : left !== null && left < 0 ? `Day ${1 - left}` : '—'}</b>
        </div>
        {now && (
          <div className="nowNext">
            <p>
              <span className="label">On now</span>
              {on.length ? on.map((i) => i.title).join(' · ') : 'Nothing scheduled'}
            </p>
            <p>
              <span className="label">Next</span>
              {next ? `${D.isoToZoned(next.startsAt, tz).time} · ${next.title}${next.place ? ` · ${next.place}` : ''}` : 'Nothing else today'}
            </p>
          </div>
        )}
        <div className="eventTools noPrint">
          <button type="button" className="button secondary" onClick={() => window.print()}>
            <Icon name="print" size={18} />
            Print a paper copy
          </button>
          <span className="hint">The run of show, status board, checklists and contacts on paper, for when the network gives up.</span>
        </div>
        {snapshot.demo && space.eventDate && (
          <label className="check previewDay">
            <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} />
            <span>
              <b>Preview event day at 5:30 pm</b>
              Sample data only: shows what is on and next as if it were the evening of the fest.
            </span>
          </label>
        )}
      </section>

      <section className="panel eventPanel" aria-labelledby="ev-board">
        <div className="panelHead">
          <h2 id="ev-board">Live status</h2>
          <span className="label">Every team, worst status below it</span>
        </div>
        <ul className="statusBoard">
          {roots.map((r) => {
            const sm = summaries.get(r.id);
            const h = sm?.health ?? 'ok';
            return (
              <li key={r.id} className={h}>
                <span className="n">{r.name}</span>
                <span className="h">
                  <Shape health={h} />
                  {HEALTH_WORD[h]}
                </span>
                <span className="c">
                  {sm?.blocked ? `${sm.blocked} blocked · ` : ''}
                  {sm?.overdue ? `${sm.overdue} overdue · ` : ''}
                  {sm?.done ?? 0}/{sm?.total ?? 0} done
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel eventPanel" aria-labelledby="ev-run">
        <div className="panelHead">
          <h2 id="ev-run">Run of show</h2>
          {days.length > 1 && (
            <div className="dayPick" role="tablist" aria-label="Day">
              {days.map((d) => (
                <button key={d} type="button" role="tab" aria-selected={d === day} onClick={() => setChosen(d)}>
                  {new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })}
                </button>
              ))}
            </div>
          )}
          {canAdd && (
            <button type="button" className="button small" onClick={() => onEdit(null)}>
              <Icon name="plus" size={16} />
              Add item
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="muted pad">Nothing in the run of show for {longDate(day)} yet.{canAdd ? ' Add what happens when, where, and who runs it.' : ''}</p>
        ) : (
          <ol className="runList">
            {items.map((item, i) => (
              <RunRowWithNow key={item.id} item={item} now={now} showNow={now !== null && i === (nowIndex === -1 ? items.length : nowIndex)} onEdit={onEdit} />
            ))}
            {now !== null && nowIndex === -1 && (
              <li className="nowLine" aria-label="Now">
                <span>Now</span>
              </li>
            )}
          </ol>
        )}
      </section>

      <section className="panel eventPanel" aria-labelledby="ev-check">
        <div className="panelHead">
          <h2 id="ev-check">Checklists to finish</h2>
          <span className="label">{checklists.length} tasks</span>
        </div>
        {checklists.length === 0 ? (
          <p className="muted pad">No open task you can see has a checklist.</p>
        ) : (
          <ul className="checkTasks">
            {checklists.map(({ t, x }) => (
              <li key={t.id}>
                <button type="button" onClick={() => open({ kind: 'task', taskId: t.id })}>
                  <span className="t">{t.title}</span>
                  <span className="mono p">
                    {x.checked}/{x.items}
                  </span>
                  <span className="bar" aria-hidden="true">
                    <i style={{ width: `${(100 * x.checked) / x.items}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ContactSheet />
    </div>
  );
}

function RunRowWithNow({ item, now, showNow, onEdit }: { item: RunItem; now: string | null; showNow: boolean; onEdit: (id: string) => void }) {
  return (
    <>
      {showNow && (
        <li className="nowLine" aria-label="Now">
          <span>Now</span>
        </li>
      )}
      <RunRow item={item} now={now} onEdit={onEdit} />
    </>
  );
}
