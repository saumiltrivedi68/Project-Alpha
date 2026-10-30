import { describe, expect, it } from 'vitest';
import {
  canClaim,
  canCreateTask,
  canSeeFullTree,
  isAncestor,
  taskEditRight,
  visibleNodeIds,
} from './permissions';
import type { Member, Role, Space, Task, TreeNode } from './types';

const member = (
  id: string,
  role: Role,
  parentMemberId: string | null,
  nodeId: string | null = null,
): Member => ({ id, spaceId: 's', userId: null, name: id, role, parentMemberId, nodeId });

// coord
//  ├─ headA ── subA ── memA
//  └─ headB ── memB
const coord = member('coord', 'coordinator', null);
const headA = member('headA', 'head', 'coord', 'teamA');
const subA = member('subA', 'sub_head', 'headA', 'teamA1');
const memA = member('memA', 'member', 'subA', 'teamA1');
const headB = member('headB', 'head', 'coord', 'teamB');
const memB = member('memB', 'member', 'headB', 'teamB');
const members = [coord, headA, subA, memA, headB, memB];

const space = (over: Partial<Space> = {}): Space => ({
  id: 's',
  name: 'Fest',
  eventDate: null,
  treeVisibility: 'heads',
  membersCanSelfCreate: true,
  inviteCode: 'abc',
  timezone: 'Asia/Kolkata',
  ...over,
});

const task = (over: Partial<Task> = {}): Task => ({
  id: 't',
  spaceId: 's',
  nodeId: 'teamA1',
  title: 'x',
  notes: null,
  ownerMemberId: null,
  createdByMemberId: null,
  size: 'M',
  status: 'todo',
  dueAt: null,
  blockedReason: null,
  openToClaim: false,
  doneAt: null,
  ...over,
});

describe('isAncestor', () => {
  it('follows the whole chain upward', () => {
    expect(isAncestor(members, 'coord', 'memA')).toBe(true);
    expect(isAncestor(members, 'headA', 'memA')).toBe(true);
    expect(isAncestor(members, 'subA', 'memA')).toBe(true);
  });
  it('is false for peers, juniors and oneself', () => {
    expect(isAncestor(members, 'headB', 'memA')).toBe(false);
    expect(isAncestor(members, 'memA', 'headA')).toBe(false);
    expect(isAncestor(members, 'memA', 'memA')).toBe(false);
  });
  it('does not loop on a corrupted cycle', () => {
    const loop = [member('x', 'head', 'y'), member('y', 'head', 'x')];
    expect(isAncestor(loop, 'z', 'x')).toBe(false);
  });
});

describe('canCreateTask', () => {
  it('lets a head create for anyone below, but not for another head’s people', () => {
    expect(canCreateTask(headA, 'memA', members, space())).toBe(true);
    expect(canCreateTask(headA, 'subA', members, space())).toBe(true);
    expect(canCreateTask(headA, 'memB', members, space())).toBe(false);
  });
  it('lets the coordinator create for everyone', () => {
    for (const m of members) expect(canCreateTask(coord, m.id, members, space())).toBe(true);
  });
  it('never lets anyone create tasks for someone above them', () => {
    expect(canCreateTask(memA, 'headA', members, space())).toBe(false);
    expect(canCreateTask(subA, 'coord', members, space())).toBe(false);
  });
  it('lets members add their own tasks only when the space allows it', () => {
    expect(canCreateTask(memA, 'memA', members, space({ membersCanSelfCreate: true }))).toBe(true);
    expect(canCreateTask(memA, 'memA', members, space({ membersCanSelfCreate: false }))).toBe(false);
  });
  it('always lets heads add their own tasks', () => {
    expect(canCreateTask(headA, 'headA', members, space({ membersCanSelfCreate: false }))).toBe(true);
  });
  it('restricts open-board tasks to managers', () => {
    expect(canCreateTask(headA, null, members, space())).toBe(true);
    expect(canCreateTask(subA, null, members, space())).toBe(true);
    expect(canCreateTask(memA, null, members, space())).toBe(false);
  });
});

describe('taskEditRight', () => {
  it('gives anyone above the owner full rights', () => {
    const t = task({ ownerMemberId: 'memA', createdByMemberId: 'headA' });
    expect(taskEditRight(headA, t, members)).toBe('full');
    expect(taskEditRight(coord, t, members)).toBe('full');
    expect(taskEditRight(subA, t, members)).toBe('full');
  });
  it('gives an owner status-only rights on a task assigned from above', () => {
    const t = task({ ownerMemberId: 'memA', createdByMemberId: 'headA' });
    expect(taskEditRight(memA, t, members)).toBe('status');
  });
  it('gives an owner full rights on a task they created themselves', () => {
    const t = task({ ownerMemberId: 'memA', createdByMemberId: 'memA' });
    expect(taskEditRight(memA, t, members)).toBe('full');
  });
  it('gives nothing to peers or to other branches', () => {
    const t = task({ ownerMemberId: 'memA', createdByMemberId: 'headA' });
    expect(taskEditRight(memB, t, members)).toBe('none');
    expect(taskEditRight(headB, t, members)).toBe('none');
  });
  it('lets managers, and only managers, edit an unowned open task', () => {
    const t = task({ ownerMemberId: null, openToClaim: true });
    expect(taskEditRight(headA, t, members)).toBe('full');
    expect(taskEditRight(memA, t, members)).toBe('none');
  });
});

describe('canClaim', () => {
  it('allows claiming only open, unowned tasks', () => {
    expect(canClaim(task({ openToClaim: true }))).toBe(true);
    expect(canClaim(task({ openToClaim: false }))).toBe(false);
    expect(canClaim(task({ openToClaim: true, ownerMemberId: 'memA' }))).toBe(false);
  });
});

describe('tree visibility', () => {
  const nodes: TreeNode[] = [
    { id: 'teamA', spaceId: 's', parentId: null, name: 'A', headMemberId: 'headA', sort: 0 },
    { id: 'teamA1', spaceId: 's', parentId: 'teamA', name: 'A1', headMemberId: 'subA', sort: 0 },
    { id: 'teamA2', spaceId: 's', parentId: 'teamA', name: 'A2', headMemberId: null, sort: 1 },
    { id: 'teamB', spaceId: 's', parentId: null, name: 'B', headMemberId: 'headB', sort: 1 },
    { id: 'teamB1', spaceId: 's', parentId: 'teamB', name: 'B1', headMemberId: null, sort: 0 },
  ];

  it('shows heads and the coordinator the whole tree', () => {
    expect(canSeeFullTree(coord, space())).toBe(true);
    expect(canSeeFullTree(headB, space())).toBe(true);
    expect(canSeeFullTree(memA, space())).toBe(false);
    expect(canSeeFullTree(subA, space())).toBe(false);
  });
  it('shows everyone the whole tree when the space is opened to the team', () => {
    expect(canSeeFullTree(memA, space({ treeVisibility: 'team' }))).toBe(true);
  });
  it('limits others to their own branch: path up, themselves and everything below', () => {
    const ids = visibleNodeIds(memA, space(), nodes);
    expect([...ids].sort()).toEqual(['teamA', 'teamA1']);
    const subIds = visibleNodeIds(member('top', 'member', null, 'teamA'), space(), nodes);
    expect([...subIds].sort()).toEqual(['teamA', 'teamA1', 'teamA2']);
  });
  it('shows nothing to someone with no team', () => {
    expect(visibleNodeIds(member('x', 'member', null, null), space(), nodes).size).toBe(0);
  });
  it('shows the full list when the space is open', () => {
    expect(visibleNodeIds(memB, space({ treeVisibility: 'team' }), nodes).size).toBe(5);
  });
});
