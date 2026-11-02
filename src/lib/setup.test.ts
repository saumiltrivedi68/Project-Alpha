import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import { setupProgress } from './setup';
import type { SpaceSnapshot } from './snapshot';

const full = demoSnapshot('2026-10-30');
const coordinator = full.members.find((m) => m.role === 'coordinator')!;
const fresh: SpaceSnapshot = {
  ...full,
  space: { ...full.space, eventDate: null },
  nodes: [],
  members: [coordinator],
  tasks: [],
};
const stepOf = (s: Parameters<typeof setupProgress>[0], id: string) => setupProgress(s).steps.find((x) => x.id === id)!;

describe('the setup guide', () => {
  it('starts with nothing done and points at the event date', () => {
    const p = setupProgress(fresh);
    expect(p.done).toBe(0);
    expect(p.complete).toBe(false);
    expect(p.next).toBe('date');
    expect(p.steps.map((s) => s.id)).toEqual(['date', 'teams', 'heads', 'invite', 'place', 'task']);
  });

  it('counts a filled-in space as complete', () => {
    const p = setupProgress(full);
    expect(p.complete).toBe(true);
    expect(p.next).toBeNull();
  });

  it('ticks the date off on its own and moves on to teams', () => {
    const p = setupProgress({ ...fresh, space: { ...fresh.space, eventDate: '2026-11-22' } });
    expect(p.done).toBe(1);
    expect(p.next).toBe('teams');
  });

  it('does not count heads or placing people before there is anyone to count', () => {
    expect(stepOf(fresh, 'heads').done).toBe(false);
    expect(stepOf(fresh, 'place').done).toBe(false);
  });

  it('names the teams without a head', () => {
    const teams = full.nodes.filter((n) => n.parentId === null);
    const nodes = full.nodes.map((n) => (n.id === teams[0].id ? { ...n, headMemberId: null } : n));
    const step = stepOf({ ...full, nodes }, 'heads');
    expect(step.done).toBe(false);
    expect(step.detail).toContain(teams[0].name);
    expect(step.detail).toMatch(/^1 team has no head yet/);
  });

  it('names people waiting to be placed, three at most', () => {
    const members = full.members.map((m) => (m.role === 'coordinator' ? m : { ...m, nodeId: null }));
    const step = stepOf({ ...full, members }, 'place');
    expect(step.done).toBe(false);
    expect(step.detail).toMatch(/people are waiting to be placed: .+, .+, .+…\.$/);
  });

  it('needs someone besides the coordinator for the invite step', () => {
    expect(stepOf(fresh, 'invite').done).toBe(false);
    expect(stepOf({ ...fresh, members: full.members.slice(0, 2) }, 'invite').done).toBe(true);
  });
});
