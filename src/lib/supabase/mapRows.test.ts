import { describe, expect, it } from 'vitest';
import { buildSnapshot, type SpaceRows } from './mapRows';

const rows = (): SpaceRows => ({
  space: {
    id: 's1',
    name: 'Antaragni',
    event_date: '2026-11-20',
    tree_visibility: 'heads',
    members_can_self_create: true,
    invite_code: 'abc',
  },
  members: [
    { id: 'm1', space_id: 's1', user_id: 'u1', role: 'coordinator', parent_member_id: null, node_id: null },
    { id: 'm2', space_id: 's1', user_id: 'u2', role: 'head', parent_member_id: 'm1', node_id: 'n1' },
  ],
  profiles: [{ id: 'u1', display_name: 'Asha  ' }],
  nodes: [
    { id: 'n1', space_id: 's1', parent_id: null, name: 'Logistics', head_member_id: 'm2', sort: 0 },
    { id: 'n2', space_id: 's1', parent_id: null, name: 'Stage', head_member_id: null, sort: 1 },
  ],
  tasks: [
    {
      id: 't1', space_id: 's1', node_id: 'n1', title: 'Book vans', notes: null, owner_member_id: 'm2',
      created_by_member_id: 'm1', size: 'L', status: 'doing', due_at: '2026-11-02',
      blocked_reason: null, open_to_claim: false, done_at: null,
    },
    {
      id: 't2', space_id: 's1', node_id: 'hidden', title: 'Not placeable', notes: 'x', owner_member_id: 'm1',
      created_by_member_id: 'm1', size: 'S', status: 'todo', due_at: null,
      blocked_reason: null, open_to_claim: false, done_at: null,
    },
  ],
  deps: [
    { id: 'd1', space_id: 's1', node_id: 'n2', waits_on_node_id: 'n1', note: null },
    { id: 'd2', space_id: 's1', node_id: 'n2', waits_on_node_id: 'hidden', note: null },
  ],
});

describe('buildSnapshot', () => {
  it('finds the signed-in member and maps names, with a fallback for no profile', () => {
    const snap = buildSnapshot(rows(), 'u1', '2026-10-30')!;
    expect(snap.me.id).toBe('m1');
    expect(snap.me.name).toBe('Asha');
    expect(snap.members.find((m) => m.id === 'm2')!.name).toBe('Someone');
    expect(snap.demo).toBe(false);
    expect(snap.today).toBe('2026-10-30');
  });

  it('returns null for someone who is not in the space', () => {
    expect(buildSnapshot(rows(), 'stranger', '2026-10-30')).toBeNull();
  });

  it('maps column names to the app names', () => {
    const snap = buildSnapshot(rows(), 'u1', '2026-10-30')!;
    expect(snap.space).toMatchObject({ eventDate: '2026-11-20', treeVisibility: 'heads', membersCanSelfCreate: true, inviteCode: 'abc' });
    expect(snap.tasks[0]).toMatchObject({ ownerMemberId: 'm2', dueAt: '2026-11-02', size: 'L', status: 'doing' });
    expect(snap.nodes[0]).toMatchObject({ headMemberId: 'm2', parentId: null });
  });

  it('keeps every task the database returned, but drops arrows to teams the viewer cannot see', () => {
    // The database only returns tasks this person may read; one in a hidden team is their own or on the open board.
    const snap = buildSnapshot(rows(), 'u1', '2026-10-30')!;
    expect(snap.tasks.map((t) => t.id)).toEqual(['t1', 't2']);
    expect(snap.deps.map((d) => d.id)).toEqual(['d1']);
  });

  it('maps checklist items and attachments, dropping any for tasks it does not have', () => {
    const r = rows();
    r.checklist = [
      { id: 'c1', task_id: 't1', space_id: 's1', text: 'Call vendor', done: true, sort: 1 },
      { id: 'c2', task_id: 'gone', space_id: 's1', text: 'Orphan', done: false, sort: 1 },
    ];
    r.attachments = [
      { id: 'a1', task_id: 't1', space_id: 's1', path: 's1/t1/x.pdf', name: 'x.pdf', size_bytes: 2048, mime: 'application/pdf', uploaded_by_member_id: 'm1', created_at: '2026-10-30T10:00:00Z' },
    ];
    const snap = buildSnapshot(r, 'u1', '2026-10-30')!;
    expect(snap.checklist).toEqual([{ id: 'c1', taskId: 't1', spaceId: 's1', text: 'Call vendor', done: true, sort: 1 }]);
    expect(snap.attachments[0]).toMatchObject({ taskId: 't1', sizeBytes: 2048, uploadedByMemberId: 'm1' });
  });

  it('maps requests and drops any with a kind or status it does not know', () => {
    const r = rows();
    const req = {
      id: 'r1', space_id: 's1', task_id: 't1', kind: 'extension', from_member_id: 'm2', note: 'Vans are booked out',
      proposed_due: '2026-11-05', proposed_owner_member_id: null, status: 'pending', decided_by_member_id: null,
      decision_note: null, decided_at: null, created_at: '2026-10-30T10:00:00Z',
    };
    r.requests = [req, { ...req, id: 'r2', kind: 'nap' }, { ...req, id: 'r3', status: 'maybe' }];
    const snap = buildSnapshot(r, 'u1', '2026-10-30')!;
    expect(snap.requests).toEqual([
      {
        id: 'r1', spaceId: 's1', taskId: 't1', kind: 'extension', fromMemberId: 'm2', note: 'Vans are booked out',
        proposedDue: '2026-11-05', proposedOwnerMemberId: null, status: 'pending', decidedByMemberId: null,
        decisionNote: null, decidedAt: null, createdAt: '2026-10-30T10:00:00Z',
      },
    ]);
    expect(buildSnapshot(rows(), 'u1', '2026-10-30')!.requests).toEqual([]);
  });

  it('cuts a timestamp down to a date and falls back on unknown values', () => {
    const r = rows();
    r.space.event_date = '2026-11-20T00:00:00+00:00';
    r.tasks[0].status = 'weird';
    r.tasks[0].size = 'XL';
    r.members[0].role = 'boss';
    r.space.tree_visibility = 'everyone';
    const snap = buildSnapshot(r, 'u1', '2026-10-30')!;
    expect(snap.space.eventDate).toBe('2026-11-20');
    expect(snap.tasks[0]).toMatchObject({ status: 'todo', size: 'M' });
    expect(snap.me.role).toBe('member');
    expect(snap.space.treeVisibility).toBe('heads');
  });
});
