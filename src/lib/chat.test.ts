import { describe, expect, it } from 'vitest';
import * as C from './chat';
import { demoSnapshot } from './demo';
import { demoChat } from './demoChat';

const TODAY = '2026-10-30';
const snap = demoSnapshot(TODAY);
const member = (id: string) => snap.members.find((m) => m.id === id)!;
const chat = demoChat(snap);
const NOW = `${TODAY}T15:00:00.000Z`;
const must = (r: C.ChatApplied) => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const names = (id: string) =>
  C.groupsFor(member(id), snap.members, chat.groups)
    .map((g) => C.groupName(g, snap.members, snap.nodes, snap.space.name))
    .sort();

describe('who is in which group', () => {
  it('puts each person in their own group and those of everyone above them', () => {
    expect(names('pooja')).toEqual(["Everyone in Antaragni '26", 'Show Management', 'Stage & sound']);
    expect(names('dhruv')).toEqual(["Everyone in Antaragni '26", 'Show Management', 'Stage & sound']);
    expect(names('tanvi')).toEqual(["Everyone in Antaragni '26", 'Show Management']);
    expect(names('aditi')).toEqual(["Everyone in Antaragni '26"]);
  });

  it('follows a change of reporting line at once', () => {
    const moved = snap.members.map((m) => (m.id === 'pooja' ? { ...m, parentMemberId: 'kunal' } : m));
    const groups = C.groupsFor(moved.find((m) => m.id === 'pooja')!, moved, chat.groups).map((g) => g.id);
    expect(groups).toContain('group-kunal');
    expect(groups).not.toContain('group-dhruv');
  });

  it('closes a group when its leader stops leading', () => {
    const demoted = snap.members.map((m) => (m.id === 'dhruv' ? { ...m, role: 'member' as const } : m));
    expect(C.groupsFor(demoted.find((m) => m.id === 'pooja')!, demoted, chat.groups).map((g) => g.id)).not.toContain('group-dhruv');
  });
});

describe('messages', () => {
  it('finds @mentions by first or full name, among group members only', () => {
    const people = C.groupMembers(chat.groups.find((g) => g.id === 'group-tanvi')!, snap.members);
    expect(C.mentionsIn('@Kunal and @pooja verma, see this', people).sort()).toEqual(['kunal', 'pooja']);
    expect(C.mentionsIn('email kunal@example.com', people)).toEqual([]);
    expect(C.mentionsIn('@Ishaan please', people)).toEqual([]);
  });

  it('counts unread messages from others since I last read', () => {
    expect(C.unreadCount(chat, 'group-tanvi', 'kunal')).toBe(2);
    expect(C.unreadCount(chat, 'group-tanvi', 'siddharth')).toBe(1);
  });

  it('lets members post, but only the leader when it is announcements only', () => {
    const s = must(C.postMessage(chat, member('pooja'), snap.members, 'group-tanvi', { body: 'On my way', replyToId: null, taskId: null, file: null }, NOW));
    expect(s.messages.at(-1)).toMatchObject({ authorMemberId: 'pooja', body: 'On my way' });
    expect(C.postMessage(chat, member('pooja'), snap.members, 'group-aditi', { body: 'Hi all', replyToId: null, taskId: null, file: null }, NOW)).toMatchObject({ ok: false });
    expect(C.postMessage(chat, member('aditi'), snap.members, 'group-aditi', { body: 'Hi all', replyToId: null, taskId: null, file: null }, NOW).ok).toBe(true);
    expect(C.postMessage(chat, member('ishaan'), snap.members, 'group-tanvi', { body: 'Not my group', replyToId: null, taskId: null, file: null }, NOW).ok).toBe(false);
  });

  it('lets only the author edit or delete, and keeps a deleted message’s place', () => {
    expect(C.editMessage(chat, member('tanvi'), snap.members, 'msg-8', 'Changed', NOW).ok).toBe(false);
    const edited = must(C.editMessage(chat, member('siddharth'), snap.members, 'msg-8', 'Can take the 5 am shift on both days', NOW));
    expect(edited.messages.find((m) => m.id === 'msg-8')!.editedAt).toBe(NOW);
    const deleted = must(C.deleteMessage(edited, member('siddharth'), 'msg-8', NOW));
    expect(deleted.messages.find((m) => m.id === 'msg-8')).toMatchObject({ body: null, deletedAt: NOW });
    expect(deleted.messages).toHaveLength(chat.messages.length);
  });

  it('lets only the leader pin, and only group members react', () => {
    expect(C.pinMessage(chat, member('kunal'), 'msg-8', true, NOW).ok).toBe(false);
    expect(must(C.pinMessage(chat, member('tanvi'), 'msg-8', true, NOW)).messages.find((m) => m.id === 'msg-8')!.pinnedAt).toBe(NOW);
    const r = must(C.toggleReaction(chat, member('pooja'), snap.members, 'msg-8', 'on_it'));
    expect(r.reactions.filter((x) => x.messageId === 'msg-8')).toHaveLength(2);
    expect(must(C.toggleReaction(r, member('pooja'), snap.members, 'msg-8', 'on_it')).reactions).toHaveLength(chat.reactions.length);
    expect(C.toggleReaction(chat, member('ishaan'), snap.members, 'msg-8', '+1').ok).toBe(false);
  });

  it('searches one group’s text and file names', () => {
    expect(C.searchMessages(chat.messages, 'group-tanvi', 'stage plot').map((m) => m.id)).toEqual(['msg-4']);
    expect(C.searchMessages(chat.messages, 'group-dhruv', 'stage plot')).toEqual([]);
  });

  it('sends an "I’m blocked" notice to the owner’s boss’s group', () => {
    expect(C.blockedNoticeGroup(chat, 'pooja', snap.members)?.id).toBe('group-dhruv');
    expect(C.blockedNoticeGroup(chat, 'dhruv', snap.members)?.id).toBe('group-tanvi');
  });
});
