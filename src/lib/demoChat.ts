import { addDays } from './demo';
import type { ChatGroup, ChatMessage, ChatReaction, ChatState } from './chat';
import { LEADER_ROLES } from './chat';
import type { SpaceSnapshot } from './snapshot';

/** Sample conversations for the demo. Every person and message is made up. */
export function demoChat(s: SpaceSnapshot): ChatState {
  const groups: ChatGroup[] = s.members
    .filter((m) => LEADER_ROLES.includes(m.role))
    .map((m) => ({ id: `group-${m.id}`, spaceId: s.space.id, leaderMemberId: m.id, announcementsOnly: m.role === 'coordinator' }));

  const yesterday = addDays(s.today, -1);
  const at = (day: string, hhmm: string) => `${day}T${hhmm}:00.000Z`;
  const task = (title: string) => s.tasks.find((t) => t.title === title)?.id ?? null;
  let n = 0;
  const msg = (
    groupId: string,
    author: string,
    when: string,
    body: string | null,
    extra: Partial<ChatMessage> = {},
  ): ChatMessage => ({
    id: `msg-${(n += 1)}`,
    groupId: `group-${groupId}`,
    spaceId: s.space.id,
    authorMemberId: author,
    kind: 'text',
    body,
    replyToId: null,
    taskId: null,
    file: null,
    mentionMemberIds: [],
    editedAt: null,
    deletedAt: null,
    pinnedAt: null,
    createdAt: when,
    ...extra,
  });

  const messages: ChatMessage[] = [
    msg('aditi', 'aditi', at(yesterday, '12:30'), 'Core meet moved to 9 pm tonight, LHC 18. Heads, bring your top three risks.', {
      pinnedAt: at(yesterday, '12:31'),
    }),
    msg('aditi', 'aditi', at(s.today, '04:10'), 'Thank you for last night. Finance will share the revised budget sheet by Saturday.'),

    msg('tanvi', 'tanvi', at(yesterday, '15:44'), 'Pronite 1 run-of-show is final. Load-in at the OAT starts 2 pm on the day. Nobody goes on stage without a crew band.', {
      pinnedAt: at(yesterday, '15:45'),
    }),
    msg('tanvi', 'kunal', at(s.today, '13:12'), 'Sound vendor sent the revised stage plot. Monitors move downstage, so we need two extra 32A lines.'),
    msg('tanvi', 'dhruv', at(s.today, '13:17'), '@Kunal two extra lines changes the generator quote. Raising it with Finance now.', {
      replyToId: 'msg-4',
      taskId: task('Two extra 32A power lines for monitors'),
      mentionMemberIds: ['kunal'],
    }),
    msg('tanvi', 'pooja', at(s.today, '13:35'), 'Vendor has not confirmed numbers', {
      kind: 'blocked',
      taskId: task('Barricades for OAT front row'),
    }),
    msg('tanvi', 'ritika', at(s.today, '13:50'), null, { deletedAt: at(s.today, '13:51') }),
    msg('tanvi', 'siddharth', at(s.today, '13:54'), 'Can take the 5 am load-in shift on day 1. Put me down.'),

    msg('dhruv', 'dhruv', at(s.today, '09:05'), 'Line check for Pronite 1 is at 4 pm on the day. @Siddharth can you own the schedule?', {
      mentionMemberIds: ['siddharth'],
    }),
    msg('dhruv', 'siddharth', at(s.today, '09:20'), 'Yes. Draft by Monday.'),
  ];

  const reactions: ChatReaction[] = [
    { messageId: 'msg-3', memberId: 'kunal', reaction: 'seen' },
    { messageId: 'msg-3', memberId: 'dhruv', reaction: 'seen' },
    { messageId: 'msg-3', memberId: 'ritika', reaction: 'seen' },
    { messageId: 'msg-5', memberId: 'kunal', reaction: '+1' },
    { messageId: 'msg-5', memberId: 'tanvi', reaction: '+1' },
    { messageId: 'msg-8', memberId: 'tanvi', reaction: 'thanks' },
  ];

  // Everyone has read everything before this morning; today's messages start unread.
  const reads = Object.fromEntries(groups.map((g) => [g.id, at(s.today, '13:20')]));
  return { groups, messages, reactions, reads };
}
