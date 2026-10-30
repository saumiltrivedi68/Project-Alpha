import type { SpaceSnapshot } from './snapshot';
import type {
  Member,
  NodeDependency,
  Role,
  Space,
  Task,
  TaskSize,
  TaskStatus,
  TreeNode,
} from './types';

/** YYYY-MM-DD for `today` plus `days`, in UTC. */
export function addDays(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Made-up sample data for trying the screens without a database. Names,
 * teams and dates are invented; due dates are set relative to `today` so the
 * demo always shows overdue, due-soon and blocked work.
 */
export function demoSnapshot(today: string): SpaceSnapshot {
  const space: Space = {
    id: 'demo',
    name: "Antaragni '26",
    eventDate: addDays(today, 47),
    treeVisibility: 'heads',
    membersCanSelfCreate: true,
    inviteCode: 'demo',
  };

  const member = (
    id: string,
    name: string,
    role: Role,
    parentMemberId: string | null,
    nodeId: string | null = null,
  ): Member => ({ id, spaceId: 'demo', userId: null, name, role, parentMemberId, nodeId });

  const members: Member[] = [
    member('ananya', 'Ananya R.', 'coordinator', null),
    member('karan', 'Karan M.', 'head', 'ananya', 'hosp'),
    member('riya', 'Riya S.', 'sub_head', 'karan', 'accom'),
    member('kabir', 'Kabir T.', 'member', 'riya', 'accom'),
    member('meera', 'Meera D.', 'member', 'karan', 'food'),
    member('ishita', 'Ishita V.', 'head', 'ananya', 'spon'),
    member('pranav', 'Pranav N.', 'member', 'ishita', 'cospon'),
    member('dev', 'Dev P.', 'head', 'ananya', 'pub'),
    member('sara', 'Sara K.', 'member', 'dev', 'print'),
    member('neha', 'Neha B.', 'head', 'ananya', 'log'),
    member('arjun', 'Arjun S.', 'head', 'ananya', 'cult'),
    member('isha', 'Isha G.', 'member', 'arjun', 'regs'),
  ];

  let order = 0;
  const node = (
    id: string,
    name: string,
    parentId: string | null,
    headMemberId: string | null = null,
  ): TreeNode => ({ id, spaceId: 'demo', parentId, name, headMemberId, sort: (order += 1) });

  const nodes: TreeNode[] = [
    node('hosp', 'Hospitality', null, 'karan'),
    node('accom', 'Accommodation', 'hosp', 'riya'),
    node('food', 'Food & hydration', 'hosp'),
    node('recep', 'Guest reception', 'hosp'),
    node('med', 'Medical desk', 'hosp'),
    node('spon', 'Sponsorship', null, 'ishita'),
    node('title', 'Title sponsor', 'spon'),
    node('cospon', 'Co-sponsors', 'spon'),
    node('inkind', 'In-kind partners', 'spon'),
    node('pub', 'Publicity', null, 'dev'),
    node('social', 'Social media', 'pub'),
    node('print', 'Print & posters', 'pub'),
    node('reps', 'Campus reps', 'pub'),
    node('press', 'Press & media', 'pub'),
    node('log', 'Logistics', null, 'neha'),
    node('venue', 'Venue permits', 'log'),
    node('stage', 'Stage & sound', 'log'),
    node('transport', 'Transport', 'log'),
    node('cult', 'Cultural events', null, 'arjun'),
    node('pro', 'Pro-nights', 'cult'),
    node('contests', 'Contests', 'cult'),
    node('regs', 'Registrations', 'cult'),
    node('judges', 'Judging panel', 'cult'),
  ];

  let n = 0;
  const task = (
    nodeId: string,
    title: string,
    owner: string | null,
    status: TaskStatus,
    dueIn: number | null,
    extra: Partial<Task> = {},
    size: TaskSize = 'M',
  ): Task => ({
    id: `task-${(n += 1)}`,
    spaceId: 'demo',
    nodeId,
    title,
    ownerMemberId: owner,
    createdByMemberId: 'ananya',
    size,
    status,
    dueAt: dueIn === null ? null : addDays(today, dueIn),
    blockedReason: null,
    openToClaim: false,
    doneAt: status === 'done' ? addDays(today, -1) : null,
    ...extra,
  });

  const tasks: Task[] = [
    // Hospitality
    task('accom', 'Confirm guest-house block', 'riya', 'blocked', 9, {
      blockedReason: 'Waiting on Title sponsor to confirm the budget',
    }),
    task('accom', 'Collect room preferences', 'kabir', 'doing', 12),
    task('accom', 'Book hostel wing for volunteers', 'kabir', 'done', -5),
    task('accom', 'Draft arrival schedule', 'riya', 'done', -8),
    task('food', 'Sign the caterer contract', 'meera', 'doing', -3),
    task('food', 'Plan water points', 'meera', 'todo', 20),
    task('recep', 'Print guest welcome kits', 'karan', 'doing', 25),
    task('recep', 'Assign reception volunteers', 'karan', 'done', -2),
    task('med', 'Arrange first-aid desk', 'karan', 'doing', 30),
    task('med', 'Line up ambulance on call', 'karan', 'done', -6),
    // Sponsorship
    task('title', 'Close title sponsor', 'ishita', 'todo', 2),
    task('title', 'Send revised proposal', 'ishita', 'done', -4),
    task('cospon', 'Get MoU approved by administration', 'pranav', 'blocked', -2, {
      blockedReason: 'MoU awaiting admin approval',
    }),
    task('cospon', 'Collect sponsor logos', 'pranav', 'todo', 8),
    task('inkind', 'Confirm water and snacks partner', 'ishita', 'doing', 18),
    task('inkind', 'Agree merchandise tie-up', 'ishita', 'done', -7),
    // Publicity
    task('social', 'Schedule teaser posts', 'dev', 'doing', 14),
    task('social', 'Shoot the announcement reel', 'dev', 'done', -9),
    task('print', 'Finalise poster design', 'sara', 'doing', 12),
    task('print', 'Print posters and banners', 'sara', 'todo', 20),
    task('reps', 'Brief campus reps', 'dev', 'doing', 16),
    task('reps', 'Create rep onboarding sheet', 'dev', 'done', -3),
    task('press', 'Send press release', 'dev', 'todo', 22),
    task('press', 'Confirm media partners', 'dev', 'done', -10),
    // Logistics
    task('venue', 'Submit venue permissions', 'neha', 'doing', 15),
    task('venue', 'Get fire clearance', 'neha', 'done', -4),
    task('stage', 'Book stage and sound vendor', 'neha', 'doing', 17),
    task('stage', 'Walk through the main stage', 'neha', 'done', -6),
    task('transport', 'Arrange shuttle buses', 'neha', 'doing', 24),
    task('transport', 'Confirm airport pick-ups', 'neha', 'done', -1),
    // Cultural events
    task('pro', 'Confirm pro-night line-up', 'arjun', 'doing', 19),
    task('pro', 'Sign headliner agreement', 'arjun', 'done', -5),
    task('contests', 'Publish contest rulebooks', 'arjun', 'doing', 21),
    task('contests', 'Recruit contest coordinators', 'arjun', 'done', -8),
    task('regs', 'Open the registration portal', 'isha', 'doing', 13),
    task('regs', 'Test the payment flow', 'isha', 'done', -2),
    task('judges', 'Invite judges', 'arjun', 'doing', 23),
    task('judges', 'Draft scoring sheets', 'arjun', 'done', -7),
    // Open board
    task('social', 'Design the Instagram teaser post', null, 'todo', 10, { openToClaim: true }, 'S'),
    task('reps', 'Collect rep phone numbers into a sheet', null, 'todo', 7, { openToClaim: true }, 'S'),
    task('print', 'Proofread the poster copy', null, 'todo', 9, { openToClaim: true }, 'S'),
  ];

  const dep = (nodeId: string, waitsOnNodeId: string, note: string): NodeDependency => ({
    id: `${nodeId}-${waitsOnNodeId}`,
    spaceId: 'demo',
    nodeId,
    waitsOnNodeId,
    note,
  });
  const deps: NodeDependency[] = [
    dep('accom', 'title', 'Guest-house budget'),
    dep('print', 'cospon', 'Sponsor logos for the posters'),
  ];

  return { space, me: members[0], members, nodes, tasks, deps, today, demo: true };
}
