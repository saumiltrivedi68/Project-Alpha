import type { Member, Role, Space, Task, TreeNode } from './types';

const MANAGER_ROLES: Role[] = ['coordinator', 'head', 'sub_head'];

export function isManager(member: Member): boolean {
  return MANAGER_ROLES.includes(member.role);
}

/** True when `ancestorId` is somewhere above `memberId` in the reporting chain. */
export function isAncestor(members: Member[], ancestorId: string, memberId: string): boolean {
  const byId = new Map(members.map((m) => [m.id, m]));
  const seen = new Set<string>();
  let current = byId.get(memberId)?.parentMemberId ?? null;
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = byId.get(current)?.parentMemberId ?? null;
  }
  return false;
}

/**
 * Who may create a task for `ownerId` (null means an open-board task).
 * Authority runs down the chain. Everyone may add tasks for themselves,
 * except members, who need the space setting switched on.
 */
export function canCreateTask(
  actor: Member,
  ownerId: string | null,
  members: Member[],
  space: Space,
): boolean {
  if (ownerId === null) return isManager(actor);
  if (ownerId === actor.id) return actor.role !== 'member' || space.membersCanSelfCreate;
  return isAncestor(members, actor.id, ownerId);
}

export type EditRight = 'full' | 'status' | 'none';

/**
 * 'full' edits everything. 'status' may change only status, blocked reason
 * and notes, which is what an owner gets on a task someone above assigned.
 */
export function taskEditRight(actor: Member, task: Task, members: Member[]): EditRight {
  if (task.ownerMemberId === null) return isManager(actor) ? 'full' : 'none';
  if (isAncestor(members, actor.id, task.ownerMemberId)) return 'full';
  if (task.ownerMemberId === actor.id) {
    return task.createdByMemberId === actor.id ? 'full' : 'status';
  }
  return 'none';
}

/** Any member of the space may claim a task that is open and unowned. */
export function canClaim(task: Task): boolean {
  return task.openToClaim && task.ownerMemberId === null;
}

export function canSeeFullTree(actor: Member, space: Space): boolean {
  if (space.treeVisibility === 'team') return true;
  return actor.role === 'coordinator' || actor.role === 'head';
}

/**
 * Nodes the actor can see. When the tree is limited to heads and the
 * coordinator, everyone else sees their own node, everything below it, and
 * the path of parents above it.
 */
export function visibleNodeIds(actor: Member, space: Space, nodes: TreeNode[]): Set<string> {
  if (canSeeFullTree(actor, space)) return new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visible = new Set<string>();
  if (!actor.nodeId || !byId.has(actor.nodeId)) return visible;

  const climb = (startId: string, onNode: (id: string) => void) => {
    const seen = new Set<string>();
    let current: string | null = startId;
    while (current && byId.has(current) && !seen.has(current)) {
      onNode(current);
      seen.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  };

  // Ancestors (and the node itself).
  climb(actor.nodeId, (id) => visible.add(id));
  // Descendants: any node whose parent chain reaches the actor's node.
  for (const n of nodes) {
    let below = false;
    climb(n.id, (id) => {
      if (id === actor.nodeId) below = true;
    });
    if (below) visible.add(n.id);
  }
  return visible;
}
