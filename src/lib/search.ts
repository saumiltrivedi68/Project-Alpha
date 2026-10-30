import { groupName, groupsFor, type ChatState } from './chat';
import type { SpaceSnapshot } from './snapshot';
import { pathTo } from './tree';
import type { Member, Task, TreeNode } from './types';
import { readableTasks } from './views';
import { visibleNodeIds } from './permissions';

/*
 * Search across what this person can already see: tasks they may read, teams
 * in their tree, people in the space, and messages in their group chats.
 * Private messages are never searched: only the two devices can read them.
 */

export type SearchHit =
  | { kind: 'task'; id: string; title: string; detail: string; task: Task }
  | { kind: 'team'; id: string; title: string; detail: string }
  | { kind: 'person'; id: string; title: string; detail: string; member: Member }
  | { kind: 'message'; id: string; title: string; detail: string; groupId: string };

export const PER_KIND = 8;

/** Lower case, no accents, single spaces: "Café  Ōpen" → "cafe open". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** 0 when every word is found; lower is better. Null when a word is missing. */
function score(haystack: string, words: string[], primary: string): number | null {
  const hay = fold(haystack);
  if (!words.every((w) => hay.includes(w))) return null;
  const head = fold(primary);
  if (head.startsWith(words.join(' '))) return 0;
  if (words.every((w) => head.split(' ').some((part) => part.startsWith(w)))) return 1;
  return words.every((w) => head.includes(w)) ? 2 : 3;
}

const path = (nodes: TreeNode[], id: string) =>
  pathTo(nodes, id)
    .map((n) => n.name)
    .join(' / ');

function top<T extends { title: string }>(scored: { hit: T; s: number }[]): T[] {
  return scored
    .sort((a, b) => a.s - b.s || a.hit.title.localeCompare(b.hit.title))
    .slice(0, PER_KIND)
    .map((x) => x.hit);
}

export function searchSpace(s: SpaceSnapshot, chat: ChatState | null, query: string): Record<SearchHit['kind'], SearchHit[]> {
  const words = fold(query).split(' ').filter(Boolean);
  const none = { task: [], team: [], person: [], message: [] };
  if (words.length === 0 || fold(query).length < 2) return none;
  const memberName = (id: string | null) => s.members.find((m) => m.id === id)?.name ?? '';
  const visible = visibleNodeIds(s.me, s.space, s.nodes);

  const tasks = top(
    readableTasks(s).flatMap((t) => {
      const sc = score(`${t.title} ${t.notes ?? ''} ${t.blockedReason ?? ''}`, words, t.title);
      if (sc === null) return [];
      const owner = t.openToClaim ? 'Open board' : memberName(t.ownerMemberId) || 'No owner';
      return [{ hit: { kind: 'task' as const, id: t.id, title: t.title, detail: `${owner} · ${path(s.nodes, t.nodeId) || 'Another team'}`, task: t }, s: sc + (t.status === 'done' ? 10 : 0) }];
    }),
  );

  const teams = top(
    s.nodes
      .filter((n) => visible.has(n.id))
      .flatMap((n) => {
        const sc = score(n.name, words, n.name);
        if (sc === null) return [];
        const head = memberName(n.headMemberId);
        return [{ hit: { kind: 'team' as const, id: n.id, title: n.name, detail: [path(s.nodes, n.id), head && `led by ${head}`].filter(Boolean).join(' · ') }, s: sc }];
      }),
  );

  const people = top(
    s.members.flatMap((m) => {
      const team = m.nodeId ? s.nodes.find((n) => n.id === m.nodeId)?.name : null;
      const sc = score(`${m.name} ${team ?? ''}`, words, m.name);
      if (sc === null) return [];
      const role = { coordinator: 'Coordinator', head: 'Head', sub_head: 'Sub-head', member: 'Member' }[m.role];
      return [{ hit: { kind: 'person' as const, id: m.id, title: m.name, detail: [role, team].filter(Boolean).join(' · '), member: m }, s: sc }];
    }),
  );

  const groups = chat ? groupsFor(s.me, s.members, chat.groups) : [];
  const groupIds = new Set(groups.map((g) => g.id));
  const messages = chat
    ? chat.messages
        .filter((m) => groupIds.has(m.groupId) && !m.deletedAt)
        .flatMap((m) => {
          const text = `${m.body ?? ''} ${m.file?.name ?? ''}`;
          const sc = score(text, words, text);
          if (sc === null) return [];
          const g = groups.find((x) => x.id === m.groupId)!;
          return [{ m, g, sc }];
        })
        // Newest first among equally good matches.
        .sort((a, b) => a.sc - b.sc || b.m.createdAt.localeCompare(a.m.createdAt))
        .slice(0, PER_KIND)
        .map(({ m, g }) => ({
          kind: 'message' as const,
          id: m.id,
          title: (m.body ?? m.file?.name ?? '').slice(0, 140),
          detail: `${memberName(m.authorMemberId) || 'Someone'} in ${groupName(g, s.members, s.nodes, s.space.name)}`,
          groupId: g.id,
        }))
    : [];

  return { task: tasks, team: teams, person: people, message: messages };
}
