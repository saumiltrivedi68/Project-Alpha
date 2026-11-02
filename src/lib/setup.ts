import type { SpaceSnapshot } from './snapshot';

/*
 * The coordinator's first steps in a new space. Each step ticks itself off
 * from what is already in the space, so there is nothing to mark by hand.
 */

export type SetupStepId = 'date' | 'teams' | 'heads' | 'invite' | 'place' | 'task';

export interface SetupStep {
  id: SetupStepId;
  title: string;
  /** Why it matters, or what is still missing. */
  detail: string;
  done: boolean;
}

export interface SetupProgress {
  steps: SetupStep[];
  done: number;
  complete: boolean;
  /** The first step not yet done, which the guide points at. */
  next: SetupStepId | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function setupProgress(s: Pick<SpaceSnapshot, 'space' | 'nodes' | 'members' | 'tasks'>): SetupProgress {
  const teams = s.nodes.filter((n) => n.parentId === null);
  const headless = teams.filter((n) => !n.headMemberId);
  const others = s.members.filter((m) => m.role !== 'coordinator');
  const unplaced = others.filter((m) => !m.nodeId);

  const steps: SetupStep[] = [
    {
      id: 'date',
      title: 'Set the event date',
      detail: s.space.eventDate ? 'The countdown and the calendar count to it.' : 'The countdown, the calendar and event day count to it.',
      done: s.space.eventDate !== null,
    },
    {
      id: 'teams',
      title: 'Add your teams',
      detail: teams.length ? `${plural(teams.length, 'team', 'teams')} so far.` : 'Start from the college fest template, or add them one at a time.',
      done: teams.length > 0,
    },
    {
      id: 'heads',
      title: 'Give every team a head',
      detail:
        teams.length === 0
          ? 'Once there are teams, each needs someone leading it.'
          : headless.length
            ? `${plural(headless.length, 'team has', 'teams have')} no head yet: ${headless
                .slice(0, 3)
                .map((n) => n.name)
                .join(', ')}${headless.length > 3 ? '…' : ''}.`
            : 'Every team has someone leading it.',
      done: teams.length > 0 && headless.length === 0,
    },
    {
      id: 'invite',
      title: 'Invite people',
      detail: others.length ? `${plural(others.length, 'person has', 'people have')} joined.` : 'Share the invite link in your team group. Anyone with it joins as a member.',
      done: others.length > 0,
    },
    {
      id: 'place',
      title: 'Put everyone in a team',
      detail:
        others.length === 0
          ? 'People who join wait here until you place them.'
          : unplaced.length
            ? `${plural(unplaced.length, 'person is', 'people are')} waiting to be placed: ${unplaced
                .slice(0, 3)
                .map((m) => m.name)
                .join(', ')}${unplaced.length > 3 ? '…' : ''}.`
            : 'Everyone who joined is in a team.',
      done: others.length > 0 && unplaced.length === 0,
    },
    {
      id: 'task',
      title: 'Add the first task',
      detail: s.tasks.length ? `${plural(s.tasks.length, 'task', 'tasks')} so far.` : 'Give someone a job with a due date, or post one on the open board.',
      done: s.tasks.length > 0,
    },
  ];
  const done = steps.filter((x) => x.done).length;
  return { steps, done, complete: done === steps.length, next: steps.find((x) => !x.done)?.id ?? null };
}
