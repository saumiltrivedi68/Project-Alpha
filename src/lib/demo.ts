import type { SpaceSnapshot } from './snapshot';
import type {
  ChecklistItem,
  Member,
  NodeDependency,
  RequestKind,
  Role,
  RunItem,
  Space,
  Task,
  TaskRequest,
  TaskSize,
  TaskStatus,
  TreeNode,
} from './types';

import { zonedToIso } from './eventDay';

/** YYYY-MM-DD for `today` plus `days`, in UTC. */
export function addDays(today: string, days: number): string {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Sample data for trying the screens without a database. Team and event names
 * are Antaragni's own; every person, task and date is made up. Due dates are
 * set relative to `today` so the demo always shows overdue, due-soon and
 * blocked work.
 */
export function demoSnapshot(today: string): SpaceSnapshot {
  const space: Space = {
    id: 'demo',
    name: "Antaragni '26",
    eventDate: addDays(today, 23),
    treeVisibility: 'heads',
    membersCanSelfCreate: true,
    inviteCode: 'demo',
    timezone: 'Asia/Kolkata',
  };

  const member = (
    id: string,
    name: string,
    role: Role,
    parentMemberId: string | null,
    nodeId: string | null = null,
  ): Member => ({ id, spaceId: 'demo', userId: null, name, role, parentMemberId, nodeId });

  const members: Member[] = [
    member('aditi', 'Aditi Rao', 'coordinator', null),
    // Marketing
    member('ishaan', 'Ishaan Mehta', 'head', 'aditi', 'mkt'),
    member('karthik', 'Karthik Reddy', 'sub_head', 'ishaan', 'cospon'),
    member('zoya', 'Zoya Ansari', 'sub_head', 'ishaan', 'inkind'),
    member('aman', 'Aman Thakur', 'member', 'karthik', 'cospon'),
    // Public Relations
    member('sneha', 'Sneha Kulkarni', 'head', 'aditi', 'pr'),
    member('varun', 'Varun Malhotra', 'sub_head', 'sneha', 'ca'),
    member('tara', 'Tara Menon', 'sub_head', 'sneha', 'social'),
    // Events
    member('arnav', 'Arnav Gupta', 'head', 'aditi', 'events'),
    member('rhea', 'Rhea Dubey', 'sub_head', 'arnav', 'kavi'),
    member('aarav', 'Aarav Shah', 'sub_head', 'arnav', 'sync'),
    member('kavya', 'Kavya Bhat', 'sub_head', 'arnav', 'mridaksh'),
    // Show Management
    member('tanvi', 'Tanvi Joshi', 'head', 'aditi', 'show'),
    member('kunal', 'Kunal Bansal', 'sub_head', 'tanvi', 'pronites'),
    member('ritika', 'Ritika Sen', 'sub_head', 'tanvi', 'comedy'),
    member('dhruv', 'Dhruv Saxena', 'sub_head', 'tanvi', 'stage'),
    member('ayaan', 'Ayaan Khan', 'member', 'kunal', 'pronites'),
    member('pooja', 'Pooja Verma', 'member', 'dhruv', 'stage'),
    member('siddharth', 'Siddharth Nair', 'member', 'dhruv', 'stage'),
    member('nikhil', 'Nikhil Chauhan', 'member', 'dhruv', 'stage'),
    member('ananya', 'Ananya Pillai', 'member', 'dhruv', 'stage'),
    member('kabir', 'Kabir Malik', 'member', 'dhruv', 'stage'),
    // Hospitality & Transport
    member('rohit', 'Rohit Yadav', 'head', 'aditi', 'hosp'),
    member('neha', 'Neha Sinha', 'sub_head', 'rohit', 'accom'),
    member('mohit', 'Mohit Arora', 'sub_head', 'rohit', 'food'),
    // Finance
    member('meghna', 'Meghna Iyer', 'head', 'aditi', 'fin'),
    member('yash', 'Yash Agarwal', 'sub_head', 'meghna', 'vendors'),
  ];

  let order = 0;
  const node = (
    id: string,
    name: string,
    parentId: string | null,
    headMemberId: string | null = null,
  ): TreeNode => ({ id, spaceId: 'demo', parentId, name, headMemberId, sort: (order += 1) });

  const nodes: TreeNode[] = [
    node('mkt', 'Marketing', null, 'ishaan'),
    node('title', 'Title sponsorship', 'mkt', 'ishaan'),
    node('cospon', 'Co-sponsors', 'mkt', 'karthik'),
    node('inkind', 'In-kind partners', 'mkt', 'zoya'),
    node('pr', 'Public Relations', null, 'sneha'),
    node('ca', 'Campus ambassadors', 'pr', 'varun'),
    node('media', 'Media partners', 'pr', 'sneha'),
    node('social', 'Social media', 'pr', 'tara'),
    node('events', 'Events', null, 'arnav'),
    node('kavi', 'Kavi Sammelan & Mushaira', 'events', 'rhea'),
    node('sync', 'Synchronicity finale', 'events', 'aarav'),
    node('mridaksh', 'Mridaksh', 'events', 'kavya'),
    node('comp', 'Competitions', 'events', 'arnav'),
    node('show', 'Show Management', null, 'tanvi'),
    node('pronites', 'Pronites', 'show', 'kunal'),
    node('comedy', 'Comedy Night', 'show', 'ritika'),
    node('stage', 'Stage & sound', 'show', 'dhruv'),
    node('hosp', 'Hospitality & Transport', null, 'rohit'),
    node('accom', 'Accommodation', 'hosp', 'neha'),
    node('pickup', 'Guest pick-ups', 'hosp', 'rohit'),
    node('food', 'Food stalls', 'hosp', 'mohit'),
    node('med', 'Medical desk', 'hosp', 'rohit'),
    node('fin', 'Finance', null, 'meghna'),
    node('budget', 'Budget & approvals', 'fin', 'meghna'),
    node('vendors', 'Vendor payments', 'fin', 'yash'),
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
    notes: null,
    ownerMemberId: owner,
    createdByMemberId: 'aditi',
    size,
    status,
    dueAt: dueIn === null ? null : addDays(today, dueIn),
    blockedReason: null,
    openToClaim: false,
    doneAt: status === 'done' ? addDays(today, Math.min(dueIn ?? 0, 0) - 1) : null,
    ...extra,
  });

  const tasks: Task[] = [
    // Marketing
    task('title', 'Close title sponsor', 'ishaan', 'todo', 2),
    task('title', 'Send revised sponsorship deck', 'ishaan', 'done', -6),
    task('title', 'Agree branding positions with the sponsor', 'ishaan', 'todo', 9),
    task('title', 'Draft title sponsor contract', 'ishaan', 'doing', 6),
    task('cospon', 'Get co-sponsor MoU signed', 'karthik', 'blocked', 3, {
      blockedReason: 'Waiting on the Dean of Students office',
    }),
    task('cospon', 'Collect co-sponsor logos', 'aman', 'doing', 8),
    task('cospon', 'Shortlist bank and telecom partners', 'karthik', 'done', -9),
    task('cospon', 'Send pitch to 12 co-sponsors', 'aman', 'done', -5),
    task('inkind', 'Confirm water and snacks partner', 'zoya', 'doing', 12),
    task('inkind', 'Agree merchandise tie-up', 'zoya', 'done', -7),
    // Public Relations
    task('ca', 'Brief campus ambassadors on ticket links', 'varun', 'doing', 5),
    task('ca', 'Onboard ambassadors from 40 colleges', 'varun', 'done', -12),
    task('ca', 'Share ambassador leaderboard', 'varun', 'done', -2),
    task('media', 'Confirm media partners', 'sneha', 'done', -10),
    task('media', 'Send press release for the line-up', 'sneha', 'todo', 11),
    task('social', 'Schedule line-up teasers', 'tara', 'doing', 7),
    task('social', 'Shoot the announcement reel', 'tara', 'done', -8),
    // Events
    task('kavi', 'Confirm poets for Kavi Sammelan', 'rhea', 'doing', 10),
    task('kavi', 'Book seating for the Mushaira', 'rhea', 'done', -4),
    task('sync', 'Confirm finalist bands', 'aarav', 'doing', -2),
    task('sync', 'Share the finale stage plot with bands', 'aarav', 'todo', 9),
    task('sync', 'Announce Synchronicity results of the prelims', 'aarav', 'done', -11),
    task('mridaksh', 'Fix the Mridaksh judging panel', 'kavya', 'doing', 13),
    task('mridaksh', 'Publish Mridaksh rounds', 'kavya', 'done', -6),
    task('comp', 'Publish competition rulebooks', 'arnav', 'doing', 8),
    task('comp', 'Open registrations', 'arnav', 'done', -14),
    // Show Management
    task('pronites', 'Send artist riders to vendors', 'kunal', 'doing', 6),
    task('pronites', 'Confirm Pronite 1 run-of-show', 'kunal', 'done', -1),
    task('pronites', 'Arrange green room for artists', 'ayaan', 'todo', 12),
    task('comedy', 'Book green room for Comedy Night', 'ritika', 'doing', 9),
    task('comedy', 'Confirm comedians and set lengths', 'ritika', 'done', -3),
    task('stage', 'Barricades for OAT front row', 'pooja', 'blocked', -1, {
      blockedReason: 'Vendor has not confirmed numbers',
    }),
    task('stage', 'Two extra 32A power lines for monitors', 'dhruv', 'todo', 2),
    task('stage', 'Line-check schedule for Pronite 1', 'siddharth', 'doing', 6),
    task('stage', 'Truss load certificate', 'nikhil', 'doing', 9),
    task('stage', 'Lighting cue sheet', 'ananya', 'doing', 12),
    task('stage', 'Stage plot v3 signed off', 'dhruv', 'done', -3),
    task('stage', 'Sound vendor shortlisted', 'dhruv', 'done', -8),
    task('stage', 'Confirm OAT stage dimensions with the vendor', 'dhruv', 'doing', 4, {}, 'L'),
    task('stage', 'Plan crowd barriers with security', 'dhruv', 'todo', 5),
    task('stage', 'Get fire-safety sign-off for the pyro', 'dhruv', 'todo', 7),
    task('stage', 'Walk the OAT with the sound vendor', 'dhruv', 'done', -17),
    task('stage', 'Power load list for both stages', 'dhruv', 'done', -24),
    task('stage', 'Recce of the OAT and the main stage', 'dhruv', 'done', -30),
    task('show', 'Final walkthrough with security', 'tanvi', 'todo', 14),
    task('show', 'Fix the Show Management volunteer roster', 'tanvi', 'done', -20),
    // Hospitality & Transport
    task('accom', 'Confirm guest-house block', 'neha', 'doing', -1),
    task('accom', 'Collect artist room needs', 'neha', 'doing', 10),
    task('accom', 'Book hostel wing for volunteers', 'neha', 'done', -5),
    task('pickup', 'Arrange airport and station pick-ups', 'rohit', 'doing', 15),
    task('pickup', 'Confirm cab vendor', 'rohit', 'done', -6),
    task('food', 'Allot food stall spots', 'mohit', 'doing', 11),
    task('food', 'Sign food stall vendors', 'mohit', 'done', -9),
    task('med', 'Line up ambulance on call', 'rohit', 'done', -4),
    task('med', 'Set up first-aid desk at the OAT', 'rohit', 'todo', 20),
    // Finance
    task('budget', 'Get generator quote approved', 'meghna', 'todo', 2),
    task('budget', 'Release first advance to vendors', 'meghna', 'doing', 5),
    task('budget', 'Get budget signed by the Dean', 'meghna', 'done', -15),
    task('vendors', 'Pay sound vendor advance', 'yash', 'doing', 4),
    task('vendors', 'Reconcile September bills', 'yash', 'done', -7),
    // Open board
    task('social', 'Design the Instagram story for Pronite 1', null, 'todo', 6, { openToClaim: true }, 'S'),
    task('ca', 'Collect ambassador phone numbers into a sheet', null, 'todo', 4, { openToClaim: true }, 'S'),
    task('stage', 'Label cable runs at the OAT', null, 'todo', 10, { openToClaim: true }, 'S'),
  ];

  const dep = (nodeId: string, waitsOnNodeId: string, note: string): NodeDependency => ({
    id: `${nodeId}-${waitsOnNodeId}`,
    spaceId: 'demo',
    nodeId,
    waitsOnNodeId,
    note,
  });
  const deps: NodeDependency[] = [
    dep('accom', 'title', 'guest-house budget comes from the title sponsor'),
    dep('stage', 'budget', 'the generator quote needs Finance approval'),
  ];

  let k = 0;
  const checklist: ChecklistItem[] = [];
  const items = (title: string, list: [string, boolean][]) => {
    const t = tasks.find((x) => x.title === title);
    if (!t) return;
    list.forEach(([text, done], i) =>
      checklist.push({ id: `item-${(k += 1)}`, taskId: t.id, spaceId: 'demo', text, done, sort: i + 1 }),
    );
  };
  items('Barricades for OAT front row', [
    ['Measure the front-row line: 40 m', true],
    ['Get a quote from a second vendor', false],
    ['Confirm delivery by 2 pm on day 1', false],
  ]);
  items('Two extra 32A power lines for monitors', [
    ['Mark positions on the stage plot', true],
    ['Get the generator quote approved', false],
  ]);
  items('Confirm finalist bands', [
    ['Email the six finalists', true],
    ['Collect signed slot confirmations', false],
    ['Share tech riders with Stage & sound', false],
  ]);

  // Requests waiting for an answer, and one already answered.
  const taskId = (title: string) => tasks.find((t) => t.title === title)!.id;
  const request = (
    id: string,
    title: string,
    kind: RequestKind,
    from: string,
    note: string,
    extra: Partial<TaskRequest> = {},
  ): TaskRequest => ({
    id: `req-${id}`,
    spaceId: 'demo',
    taskId: taskId(title),
    kind,
    fromMemberId: from,
    note,
    proposedDue: null,
    proposedOwnerMemberId: null,
    status: 'pending',
    decidedByMemberId: null,
    decisionNote: null,
    decidedAt: null,
    createdAt: `${addDays(today, -1)}T15:20:00+05:30`,
    ...extra,
  });
  const requests: TaskRequest[] = [
    request('help', 'Line-check schedule for Pronite 1', 'help', 'siddharth', 'Need someone who knows the console patch list for an hour.'),
    request('handover', 'Truss load certificate', 'handover', 'nikhil', 'I am on the lighting rig all week. Kabir has time and knows the vendor.', {
      proposedOwnerMemberId: 'kabir',
    }),
    request('more-time', 'Arrange green room for artists', 'extension', 'ayaan', 'The hostel wing keys are only handed over on the 9th.', {
      proposedDue: addDays(today, 15),
    }),
    request('answered', 'Collect co-sponsor logos', 'extension', 'aman', 'Two sponsors are still choosing their logo versions.', {
      proposedDue: addDays(today, 8),
      status: 'approved',
      decidedByMemberId: 'karthik',
      decisionNote: 'Fine. Share the ones you have by Friday.',
      decidedAt: `${addDays(today, -3)}T11:05:00+05:30`,
      createdAt: `${addDays(today, -4)}T18:40:00+05:30`,
    }),
  ];

  // Event day's run of show, on the space's clock. Only some people have shared a number; all are made up.
  const day = space.eventDate!;
  const run = (id: string, at: string, until: string | null, title: string, place: string, nodeId: string | null, owner: string | null): RunItem => ({
    id: `run-${id}`,
    spaceId: 'demo',
    nodeId,
    ownerMemberId: owner,
    title,
    place,
    startsAt: zonedToIso(day, at, space.timezone),
    endsAt: until ? zonedToIso(day, until, space.timezone) : null,
    status: 'upcoming',
    note: null,
  });
  const runOfShow: RunItem[] = [
    run('brief', '07:30', '08:00', 'Volunteer briefing', 'OAT', 'show', 'tanvi'),
    run('gates', '08:30', null, 'Gates open, wristbands on', 'Main gate', null, 'aditi'),
    run('comp', '10:00', '13:00', 'Competitions, round 1', 'Lecture Hall Complex', 'comp', 'arnav'),
    run('lunch', '12:30', '14:30', 'Food stalls open', 'Food court', 'food', 'mohit'),
    run('kavi', '15:00', '17:00', 'Kavi Sammelan', 'Auditorium', 'kavi', 'rhea'),
    run('linecheck', '17:00', '18:30', 'Line check for Pronite 1', 'OAT', 'stage', 'dhruv'),
    run('sync', '18:30', '20:00', 'Synchronicity finale', 'Main stage', 'sync', 'aarav'),
    run('pronite', '20:00', '22:30', 'Pronite 1', 'OAT', 'pronites', 'kunal'),
    run('pickup', '23:00', null, 'Artists to the station', 'Guest house', 'pickup', 'rohit'),
  ];
  const phones: Record<string, string> = {
    aditi: '+91 90000 00101', tanvi: '+91 90000 00102', dhruv: '+91 90000 00103', kunal: '+91 90000 00104',
    rohit: '+91 90000 00105', arnav: '+91 90000 00106', pooja: '+91 90000 00107', meghna: '+91 90000 00108',
  };
  const withPhones = members.map((m) => ({ ...m, phone: phones[m.id] ?? null }));

  return { space, me: withPhones[0], members: withPhones, nodes, tasks, deps, checklist, attachments: [], requests, runOfShow, today, demo: true };
}
