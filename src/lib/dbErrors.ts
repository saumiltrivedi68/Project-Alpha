import { LIMITS } from './validate';

/** Shown when the database refuses a change because of who is asking. */
export const NOT_ALLOWED = 'You do not have permission to do that.';

/** Messages raised by Sangam's own rules (see supabase/migrations); safe and useful to show as they are. */
const OWN_MESSAGES = [
  'not allowed to edit this task',
  'the space and creator of a task cannot change',
  'you can only update status, blocked reason and notes on this task',
  'you cannot assign this task to that person',
  'you cannot move this task to a team you cannot see',
  'a team cannot be moved under itself or one of its own sub-teams',
  'a team cannot move to another space',
  'only someone above this team can change who heads it',
  'someone cannot report to themselves or to a person below them',
  'a space needs at least one coordinator',
  'who created a space cannot change',
  'this task has already been claimed',
  'not a member of this space',
  'ask for a date after the current due date',
  'choose someone else to take the task over',
  'a request cannot be changed once sent',
  'this request has already been answered',
  'only the person who asked can withdraw a request',
  'only someone above the person who asked can answer',
  'the task has changed since this request was sent',
  'request not found',
  'you can only change the status and note of an item you run',
  'only you can share or change your phone number',
];

const sentence = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}.`;

/** Turns a database error into something a person can act on, without leaking internals. */
export function friendlyError(message: string | null | undefined): string {
  const m = (message ?? '').toLowerCase();
  const own = OWN_MESSAGES.find((known) => m.includes(known));
  if (own) return sentence(own);
  if (m.includes('row-level security')) return NOT_ALLOWED;
  if (m.includes('tasks_blocked_needs_reason')) return 'Say what the task is waiting on, so the people above you can help.';
  if (m.includes('tasks_notes_length')) return `Keep notes under ${LIMITS.notes} characters.`;
  if (m.includes('tasks_reason_length')) return `Keep the reason under ${LIMITS.reason} characters.`;
  if (m.includes('duplicate key') && m.includes('node_dependencies')) return 'This team already waits on that one.';
  if (m.includes('node_dependencies_check')) return 'A team cannot wait on itself.';
  if (m.includes('task_requests_one_open')) return 'You have already asked. Wait for an answer, or withdraw it first.';
  if (m.includes('task_requests') && m.includes('check')) return 'Fill in what the request needs: a new date for more time, or a note saying what help you need.';
  if (m.includes('foreign key')) return 'Something this points to no longer exists. Refresh and try again.';
  return 'That was not saved. Please try again.';
}
