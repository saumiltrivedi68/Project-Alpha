import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import type { Applied } from './edits';
import * as D from './eventDay';
import type { SpaceSnapshot } from './snapshot';

const s = demoSnapshot('2026-10-30');
const as = (id: string, snap: SpaceSnapshot = s): SpaceSnapshot => ({ ...snap, me: snap.members.find((m) => m.id === id)! });
const err = (r: Applied) => (r.ok ? null : r.error);
const must = (r: Applied) => {
  if (!r.ok) throw new Error(r.error);
  return r.snapshot;
};
const TZ = 'Asia/Kolkata';
const form = (over: Record<string, string> = {}) => ({ title: 'Sound check', place: 'OAT', date: '2026-11-22', start: '17:00', end: '18:30', nodeId: 'stage', ownerMemberId: 'dhruv', note: '', ...over });

describe('time on the space clock', () => {
  it('turns India time into the exact instant and back', () => {
    expect(D.zonedToIso('2026-11-22', '19:30', TZ)).toBe('2026-11-22T14:00:00.000Z');
    expect(D.zonedToIso('2026-11-22', '02:00', TZ)).toBe('2026-11-21T20:30:00.000Z');
    expect(D.isoToZoned('2026-11-21T20:30:00.000Z', TZ)).toEqual({ date: '2026-11-22', time: '02:00' });
  });

  it('gets daylight-saving zones right on both sides of the change', () => {
    // New York leaves daylight saving on 1 November 2026.
    expect(D.zonedToIso('2026-10-31', '12:00', 'America/New_York')).toBe('2026-10-31T16:00:00.000Z');
    expect(D.zonedToIso('2026-11-02', '12:00', 'America/New_York')).toBe('2026-11-02T17:00:00.000Z');
  });
});

describe('the run-of-show form', () => {
  it('reads a day and times on the space clock', () => {
    const r = D.parseRunInput(form(), TZ);
    expect(r).toEqual({ ok: true, value: { title: 'Sound check', place: 'OAT', nodeId: 'stage', ownerMemberId: 'dhruv', startsAt: '2026-11-22T11:30:00.000Z', endsAt: '2026-11-22T13:00:00.000Z', note: null } });
  });

  it('refuses a missing name or start, and an end before the start', () => {
    expect(D.parseRunInput(form({ title: ' ' }), TZ)).toMatchObject({ ok: false, error: 'Give the item a name.' });
    expect(D.parseRunInput(form({ start: '' }), TZ)).toMatchObject({ ok: false, error: 'Pick a start time.' });
    expect(D.parseRunInput(form({ start: '25:00' }), TZ)).toMatchObject({ ok: false });
    expect(D.parseRunInput(form({ end: '16:00' }), TZ)).toMatchObject({ ok: false, error: 'The end time is before the start time.' });
    expect(D.parseRunInput(form({ date: '2026-02-30' }), TZ)).toMatchObject({ ok: false });
  });

  it('checks phone numbers', () => {
    expect(D.parsePhone(' +91 98765 43210 ')).toEqual({ ok: true, value: '+91 98765 43210' });
    expect(D.parsePhone('')).toEqual({ ok: true, value: null });
    expect(D.parsePhone('call me')).toMatchObject({ ok: false });
  });
});

describe('who edits the run of show', () => {
  const input = (over: Partial<D.RunInput> = {}): D.RunInput => ({ title: 'x', place: null, nodeId: 'stage', ownerMemberId: null, startsAt: '2026-11-22T11:30:00.000Z', endsAt: null, note: null, ...over });

  it('the head of the team or anyone above; no-team items are the coordinator’s', () => {
    expect(err(D.addRunItem(as('dhruv'), input()))).toBeNull();
    expect(err(D.addRunItem(as('tanvi'), input()))).toBeNull();
    expect(err(D.addRunItem(as('pooja'), input()))).toMatch(/permission/);
    expect(err(D.addRunItem(as('ishaan'), input()))).toMatch(/permission/);
    expect(err(D.addRunItem(as('tanvi'), input({ nodeId: null })))).toMatch(/permission/);
    expect(err(D.addRunItem(s, input({ nodeId: null })))).toBeNull();
  });

  it('the person running an item can change its status, not the item', () => {
    const kunal = as('kunal');
    const pronite = s.runOfShow.find((i) => i.title === 'Pronite 1')!;
    const live = must(D.setRunStatus(kunal, pronite.id, 'live', 'Doors at 7:45'));
    expect(live.runOfShow.find((i) => i.id === pronite.id)).toMatchObject({ status: 'live', note: 'Doors at 7:45' });
    // Kunal heads Pronites, so he can edit it; Ayaan in Pronites cannot.
    expect(err(D.setRunStatus(as('ayaan'), pronite.id, 'done', null))).toMatch(/permission/);
    const ritika = as('ritika');
    const kavi = s.runOfShow.find((i) => i.title === 'Kavi Sammelan')!;
    expect(err(D.setRunStatus(ritika, kavi.id, 'live', null))).toMatch(/permission/);
    expect(err(D.deleteRunItem(as('rhea'), kavi.id))).toBeNull();
  });

  it('cannot move an item to a team you do not run', () => {
    const line = s.runOfShow.find((i) => i.title === 'Line check for Pronite 1')!;
    expect(err(D.updateRunItem(as('dhruv'), line.id, input({ nodeId: 'kavi' })))).toMatch(/permission/);
  });
});

describe('the day', () => {
  it('lists the event day in time order and knows what is on and next', () => {
    const day = s.space.eventDate!;
    expect(D.runDays(s.runOfShow, TZ)).toEqual([day]);
    const items = D.itemsOn(s.runOfShow, day, TZ);
    expect(items[0].title).toBe('Volunteer briefing');
    const at = D.zonedToIso(day, '17:30', TZ);
    const { on, next } = D.nowAndNext(items, at);
    expect(on.map((i) => i.title)).toEqual(['Line check for Pronite 1']);
    expect(next?.title).toBe('Synchronicity finale');
    // A done item is no longer "on", even inside its time.
    const done = items.map((i) => (i.title === 'Line check for Pronite 1' ? { ...i, status: 'done' as const } : i));
    expect(D.nowAndNext(done, at).on).toEqual([]);
  });

  it('a person can share and clear their own number', () => {
    const p = must(D.setMyPhone(as('kabir'), '+91 90000 00199'));
    expect(p.members.find((m) => m.id === 'kabir')!.phone).toBe('+91 90000 00199');
    expect(must(D.setMyPhone(as('kabir', p), null)).members.find((m) => m.id === 'kabir')!.phone).toBeNull();
  });
});
