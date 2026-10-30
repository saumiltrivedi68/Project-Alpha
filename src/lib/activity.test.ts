import { describe, expect, it } from 'vitest';
import { type ActivityEntry, demoActivity, describeActivity } from './activity';
import { demoSnapshot } from './demo';

const s = demoSnapshot('2026-10-30');
const entry = (over: Partial<ActivityEntry>): ActivityEntry => ({
  id: 'a', kind: 'status', actorMemberId: 'pooja', taskId: 't', nodeId: null, subjectMemberId: null, detail: {}, createdAt: '2026-10-30T10:00:00Z', ...over,
});
const text = (e: ActivityEntry, me = 'aditi') => {
  const l = describeActivity(e, s.members, me);
  return `${l.who} ${l.before}${l.title ? ` ${l.title}` : ''}${l.after}`;
};

describe('activity sentences', () => {
  it('reads as plain sentences', () => {
    expect(text(entry({ detail: { title: 'Barricades', to: 'blocked', reason: 'Vendor silent' } }))).toBe('Pooja Verma marked Barricades blocked: “Vendor silent”');
    expect(text(entry({ kind: 'status', detail: { title: 'Barricades', to: 'done' } }))).toBe('Pooja Verma marked Barricades done');
    expect(text(entry({ kind: 'reassigned', actorMemberId: 'dhruv', subjectMemberId: 'kabir', detail: { title: 'Truss' } }))).toBe('Dhruv Saxena gave Truss to Kabir Malik');
    expect(text(entry({ kind: 'reassigned', detail: { title: 'Label cables', claimed: true } }))).toBe('Pooja Verma claimed Label cables');
    expect(text(entry({ kind: 'due_moved', actorMemberId: 'dhruv', detail: { title: 'Barricades', to: '2026-11-03' } }))).toBe('Dhruv Saxena moved Barricades to 3 Nov');
    expect(text(entry({ kind: 'task_added', actorMemberId: 'dhruv', subjectMemberId: 'kabir', detail: { title: 'Truss' } }))).toBe('Dhruv Saxena added Truss for Kabir Malik');
    expect(text(entry({ kind: 'task_added', actorMemberId: 'dhruv', detail: { title: 'Cables', open: true } }))).toBe('Dhruv Saxena added Cables to the open board');
    expect(text(entry({ kind: 'team_added', actorMemberId: 'aditi', taskId: null, detail: { name: 'Security' } }))).toBe('You added the team Security');
    expect(text(entry({ kind: 'joined', actorMemberId: null, subjectMemberId: 'kabir', taskId: null }))).toBe('Kabir Malik joined the space');
    expect(text(entry({ kind: 'request_answered', actorMemberId: 'karthik', subjectMemberId: 'aman', detail: { title: 'Logos', request: 'extension', answer: 'approved' } }))).toBe(
      'Karthik Reddy approved Aman Thakur’s request for more time on Logos',
    );
    expect(text(entry({ kind: 'request_answered', actorMemberId: 'karthik', subjectMemberId: 'aman', detail: { title: 'Logos', request: 'help', answer: 'declined' } }), 'aman')).toBe(
      'Karthik Reddy declined your request for help on Logos',
    );
    expect(text(entry({ actorMemberId: null, detail: { title: 'X', to: 'doing' } }))).toBe('Someone marked X in progress');
  });
});

describe('the demo feed', () => {
  it('is newest first and holds only what the viewer can read', () => {
    const all = demoActivity(s);
    expect(all.length).toBeGreaterThan(10);
    expect([...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))).toEqual(all);
    const pooja = demoActivity({ ...s, me: s.members.find((m) => m.id === 'pooja')! });
    const titles = pooja.map((e) => e.detail.title).filter(Boolean);
    expect(titles).toContain('Barricades for OAT front row');
    expect(titles).not.toContain('Send revised sponsorship deck');
  });
});
