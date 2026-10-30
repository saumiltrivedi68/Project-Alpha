import { pathTo } from '@/lib/tree';
import type { Member, Role, TreeNode } from '@/lib/types';

export const ROLE_LABEL: Record<Role, string> = {
  coordinator: 'Coordinator',
  head: 'Head',
  sub_head: 'Sub-head',
  member: 'Member',
};

/** "Show Management / Stage & sound", so same-named sub-teams can be told apart in a list. */
export function nodePath(nodes: TreeNode[], id: string): string {
  return pathTo(nodes, id)
    .map((n) => n.name)
    .join(' / ');
}

/** Teams in tree order with their full path, for pickers. */
export function nodeOptions(nodes: TreeNode[], ids?: (string | null)[]): { id: string; label: string }[] {
  const allowed = ids ? new Set(ids) : null;
  return nodes
    .filter((n) => !allowed || allowed.has(n.id))
    .map((n) => ({ id: n.id, label: nodePath(nodes, n.id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** People by name, with "(you)" after the person signed in. */
export function memberOptions(members: Member[], meId: string): { id: string; label: string }[] {
  return [...members]
    .sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : a.name.localeCompare(b.name)))
    .map((m) => ({ id: m.id, label: m.id === meId ? `${m.name} (you)` : m.name }));
}
