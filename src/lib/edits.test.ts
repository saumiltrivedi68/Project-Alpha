import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import * as E from './edits';
import { canChangeNode, canEditNode, moveTargets, reportingCandidates, visibleNodeIds } from './permissions';
import type { SpaceSnapshot } from './snapshot';
import { parseNodeInput, parseSpaceSettings, parseTaskInput, parseTaskStatusInput, type TaskInput } from './validate';

const TODAY = '2026-10-30';
const base = demoSnapshot(TODAY);

/** The demo seen by someone else. Aditi coordinates; Tanvi heads Show Management; Dhruv heads Stage & sound; Pooja is in it. */
const as = (memberId: string, s: SpaceSnapshot = base): SpaceSnapshot => ({ ...s, me: s.members.find((m) => m.id === memberId)! });
const node = (id: string, s: SpaceSnapshot = base) => s.nodes.find((n) => n.id === id)!;
const must = (r: E.Applied): SpaceSnapshot => {
  if (!r.ok) throw new Error(r.error);
  return r.snapshot;
};
const task = (over: Partial<TaskInput> = {}): TaskInput => ({
  nodeId: 'stage',
  title: 'Tape down cables',
  notes: null,
  ownerMemberId: 'pooja',
  openToClaim: false,
  dueAt: '2026-11-05',
  size: 'S',
  status: 'todo',
  blockedReason: null,
  ...over,
});

describe('structure rules', () => {
  it('lets the head of a team, and those above, edit inside it', () => {
    expect(canEditNode(as('dhruv').me, 'stage', base.nodes)).toBe(true);
    expect(canEditNode(as('tanvi').me, 'stage', base.nodes)).toBe(true);
    expect(canEditNode(as('kunal').me, 'stage', base.nodes)).toBe(false);
  });

  it('leaves renaming, moving and deleting a team to the people above it', () => {
    expect(canChangeNode(as('dhruv').me, node('stage'), base.nodes)).toBe(false);
    expect(canChangeNode(as('tanvi').me, node('stage'), base.nodes)).toBe(true);
    expect(canChangeNode(as('tanvi').me, node('show'), base.nodes)).toBe(false);
    expect(canChangeNode(as('aditi').me, node('show'), base.nodes)).toBe(true);
  });

  it('offers only places the actor manages, never under the team itself', () => {
    const targets = moveTargets(as('tanvi').me, node('stage'), base.nodes);
    expect(targets).toEqual(expect.arrayContaining(['show', 'pronites', 'comedy']));
    expect(targets).not.toContain('stage');
    expect(targets).not.toContain('mkt');
    expect(targets).not.toContain(null);
    expect(moveTargets(as('aditi').me, node('show'), base.nodes)).toContain(null);
  });

  it('never offers someone below a person as their boss', () => {
    const names = reportingCandidates('tanvi', base.members).map((m) => m.id);
    expect(names).toContain('aditi');
    expect(names).not.toContain('tanvi');
    expect(names).not.toContain('dhruv');
    expect(names).not.toContain('pooja');
  });

  it('shows a sub-head the teams they head, as the database does', () => {
    const s = as('dhruv');
    const seen = visibleNodeIds(s.me, s.space, s.nodes);
    expect(seen.has('stage')).toBe(true);
    expect(seen.has('mkt')).toBe(false);
  });
});

describe('form checks', () => {
  it('trims names and refuses empty or long ones', () => {
    expect(parseNodeInput({ name: '  Security  ', parentId: '', headMemberId: '' })).toEqual({
      ok: true,
      value: { name: 'Security', parentId: null, headMemberId: null },
    });
    expect(parseNodeInput({ name: '   ' }).ok).toBe(false);
    expect(parseNodeInput({ name: 'x'.repeat(121) }).ok).toBe(false);
    expect(parseNodeInput({ name: 'Ok', parentId: "a'; drop" }).ok).toBe(false);
  });

  it('checks the space name and event date in settings', () => {
    const base = { treeVisibility: 'heads', membersCanSelfCreate: true };
    expect(parseSpaceSettings({ ...base, name: "  Antaragni '26 ", eventDate: '2026-11-20' })).toEqual({
      ok: true,
      value: { ...base, name: "Antaragni '26", eventDate: '2026-11-20' },
    });
    expect(parseSpaceSettings({ ...base, name: 'Fest', eventDate: '' })).toMatchObject({ ok: true, value: { eventDate: null } });
    expect(parseSpaceSettings({ ...base, name: ' ', eventDate: '' }).ok).toBe(false);
    expect(parseSpaceSettings({ ...base, name: 'x'.repeat(121), eventDate: '' }).ok).toBe(false);
    expect(parseSpaceSettings({ ...base, name: 'Fest', eventDate: '2026-02-30' }).ok).toBe(false);
    expect(parseSpaceSettings({ ...base, name: 'Fest', eventDate: "2026-11-20'; drop" }).ok).toBe(false);
  });

  it('needs a reason for a blocked task and drops it otherwise', () => {
    expect(parseTaskInput({ ...task(), status: 'blocked', blockedReason: ' ' })).toMatchObject({ ok: false });
    expect(parseTaskInput({ ...task(), status: 'blocked', blockedReason: 'Vendor silent' })).toMatchObject({
      ok: true,
      value: { blockedReason: 'Vendor silent' },
    });
    expect(parseTaskStatusInput({ status: 'doing', blockedReason: 'old', notes: '' })).toEqual({
      ok: true,
      value: { status: 'doing', blockedReason: null, notes: null },
    });
  });

  it('puts an open-board task on no one and needs an owner otherwise', () => {
    expect(parseTaskInput({ ...task(), openToClaim: true })).toMatchObject({ ok: true, value: { ownerMemberId: null } });
    expect(parseTaskInput({ ...task(), ownerMemberId: null }).ok).toBe(false);
  });

  it('refuses dates that do not exist', () => {
    expect(parseTaskInput({ ...task(), dueAt: '2026-02-30' }).ok).toBe(false);
    expect(parseTaskInput({ ...task(), dueAt: '' })).toMatchObject({ ok: true, value: { dueAt: null } });
  });
});

describe('demo edits: teams', () => {
  it('lets the coordinator, and only the coordinator, add a top-level team', () => {
    const s = must(E.addNode(as('aditi'), { name: 'Security', parentId: null, headMemberId: null }));
    expect(s.nodes.some((n) => n.name === 'Security' && n.parentId === null)).toBe(true);
    expect(E.addNode(as('tanvi'), { name: 'Security', parentId: null, headMemberId: null })).toEqual({ ok: false, error: E.NOT_ALLOWED });
  });

  it('lets a sub-head add under their team but not rename it', () => {
    expect(E.addNode(as('dhruv'), { name: 'Lighting', parentId: 'stage', headMemberId: 'ananya' }).ok).toBe(true);
    expect(E.updateNode(as('dhruv'), 'stage', { name: 'Stage', parentId: 'show', headMemberId: 'dhruv' }).ok).toBe(false);
    expect(E.updateNode(as('tanvi'), 'stage', { name: 'Stage', parentId: 'show', headMemberId: 'dhruv' }).ok).toBe(true);
  });

  it('refuses to move a team under its own sub-team or outside the mover’s branch', () => {
    const s = must(E.addNode(as('aditi'), { name: 'Lighting', parentId: 'stage', headMemberId: null }));
    const lighting = s.nodes.find((n) => n.name === 'Lighting')!;
    expect(E.updateNode(as('aditi', s), 'stage', { name: 'Stage & sound', parentId: lighting.id, headMemberId: 'dhruv' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/under itself/),
    });
    expect(E.updateNode(as('tanvi', s), 'stage', { name: 'Stage & sound', parentId: 'mkt', headMemberId: 'dhruv' }).ok).toBe(false);
    expect(E.updateNode(as('aditi', s), 'stage', { name: 'Stage & sound', parentId: 'mkt', headMemberId: 'dhruv' }).ok).toBe(true);
  });

  it('deletes a team with its sub-teams, tasks and links, and frees its people', () => {
    const s = must(E.deleteNode(as('aditi'), 'show'));
    expect(s.nodes.some((n) => ['show', 'stage', 'pronites'].includes(n.id))).toBe(false);
    expect(s.tasks.some((t) => t.nodeId === 'stage')).toBe(false);
    expect(s.deps.some((d) => d.nodeId === 'stage')).toBe(false);
    expect(s.members.find((m) => m.id === 'pooja')!.nodeId).toBeNull();
    expect(E.deleteNode(as('dhruv'), 'stage').ok).toBe(false);
  });

  it('lets a head add and remove what their team waits on', () => {
    const s = must(E.addDependency(as('dhruv'), { nodeId: 'stage', waitsOnNodeId: 'vendors', note: null }));
    const dep = s.deps.find((d) => d.nodeId === 'stage' && d.waitsOnNodeId === 'vendors')!;
    expect(E.addDependency(as('dhruv', s), { nodeId: 'stage', waitsOnNodeId: 'vendors', note: null }).ok).toBe(false);
    expect(E.removeDependency(as('kunal', s), dep.id).ok).toBe(false);
    expect(must(E.removeDependency(as('dhruv', s), dep.id)).deps.some((d) => d.id === dep.id)).toBe(false);
  });
});

describe('demo edits: tasks', () => {
  it('lets a head give work to people below them and no one else', () => {
    expect(E.addTask(as('dhruv'), task()).ok).toBe(true);
    expect(E.addTask(as('dhruv'), task({ ownerMemberId: 'ayaan', nodeId: 'pronites' })).ok).toBe(false);
    expect(E.addTask(as('pooja'), task({ ownerMemberId: 'dhruv' })).ok).toBe(false);
  });

  it('lets a member add their own task only while the space allows it', () => {
    expect(E.addTask(as('pooja'), task()).ok).toBe(true);
    const closed = { ...as('pooja'), space: { ...base.space, membersCanSelfCreate: false } };
    expect(E.addTask(closed, task())).toMatchObject({ ok: false, error: expect.stringMatching(/does not let members/) });
  });

  it('gives an owner status-only rights on work from above', () => {
    const t = base.tasks.find((x) => x.title === 'Barricades for OAT front row')!;
    const s = must(E.updateTaskStatus(as('pooja'), t.id, { status: 'doing', blockedReason: null, notes: 'Called them again' }));
    const after = s.tasks.find((x) => x.id === t.id)!;
    expect(after).toMatchObject({ status: 'doing', blockedReason: null, notes: 'Called them again' });
    expect(E.updateTask(as('pooja'), t.id, task({ title: 'Renamed' })).ok).toBe(false);
    expect(E.deleteTask(as('pooja'), t.id).ok).toBe(false);
    expect(E.updateTaskStatus(as('kunal'), t.id, { status: 'done', blockedReason: null, notes: null }).ok).toBe(false);
  });

  it('stamps finished work with today and clears it when reopened', () => {
    const t = base.tasks.find((x) => x.title === 'Lighting cue sheet')!;
    const done = must(E.updateTaskStatus(as('ananya'), t.id, { status: 'done', blockedReason: null, notes: null }));
    expect(done.tasks.find((x) => x.id === t.id)!.doneAt).toBe(TODAY);
    const reopened = must(E.updateTaskStatus(as('ananya', done), t.id, { status: 'doing', blockedReason: null, notes: null }));
    expect(reopened.tasks.find((x) => x.id === t.id)!.doneAt).toBeNull();
  });

  it('lets any member claim an open-board task once', () => {
    const t = base.tasks.find((x) => x.openToClaim)!;
    const s = must(E.claimTask(as('pooja'), t.id));
    expect(s.tasks.find((x) => x.id === t.id)).toMatchObject({ ownerMemberId: 'pooja', openToClaim: false });
    expect(E.claimTask(as('ayaan', s), t.id).ok).toBe(false);
  });
});

describe('demo edits: people and settings', () => {
  it('leaves people and settings to the coordinator', () => {
    expect(E.updateMember(as('tanvi'), 'pooja', { role: 'member', parentMemberId: 'tanvi', nodeId: 'stage' }).ok).toBe(false);
    const settings = { name: "Antaragni '26", eventDate: '2026-11-20', treeVisibility: 'team' as const, membersCanSelfCreate: true };
    expect(E.updateSpace(as('tanvi'), settings).ok).toBe(false);
    expect(must(E.updateSpace(as('aditi'), { ...settings, name: 'Antaragni 2026', membersCanSelfCreate: false })).space).toMatchObject({
      name: 'Antaragni 2026',
      eventDate: '2026-11-20',
      treeVisibility: 'team',
      membersCanSelfCreate: false,
    });
    expect(must(E.updateSpace(as('aditi'), { ...settings, eventDate: null })).space.eventDate).toBeNull();
  });

  it('refuses a reporting loop and keeps a coordinator', () => {
    expect(E.updateMember(as('aditi'), 'tanvi', { role: 'head', parentMemberId: 'pooja', nodeId: 'show' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/below them/),
    });
    expect(E.updateMember(as('aditi'), 'aditi', { role: 'head', parentMemberId: null, nodeId: null })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at least one coordinator/),
    });
    const s = must(E.updateMember(as('aditi'), 'pooja', { role: 'sub_head', parentMemberId: 'dhruv', nodeId: 'stage' }));
    expect(s.members.find((m) => m.id === 'pooja')!.role).toBe('sub_head');
  });
});
