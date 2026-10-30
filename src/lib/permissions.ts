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

/** Coordinator, or the head of this node or of any node above it. Mirrors can_edit_node. */
export function canEditNode(actor: Member, nodeId: string, nodes: TreeNode[]): boolean {
  if (actor.role === 'coordinator') return true;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  let current = byId.get(nodeId);
  while (current && !seen.has(current.id)) {
    if (current.headMemberId === actor.id) return true;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return false;
}

/** Adding a team under `parentId`; a new top-level team needs the coordinator. Mirrors can_manage_structure. */
export function canManageStructure(actor: Member, parentId: string | null, nodes: TreeNode[]): boolean {
  if (parentId === null) return actor.role === 'coordinator';
  return canEditNode(actor, parentId, nodes);
}

/**
 * Renaming, moving, deleting a team or changing who heads it: you manage what
 * sits below you, so this needs rights over the team above it.
 */
export function canChangeNode(actor: Member, node: TreeNode, nodes: TreeNode[]): boolean {
  return canManageStructure(actor, node.parentId, nodes);
}

/** Where `node` may be moved: places the actor manages, never under itself. `null` is the top level. */
export function moveTargets(actor: Member, node: TreeNode, nodes: TreeNode[]): (string | null)[] {
  const below = new Set([node.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.parentId && below.has(n.parentId) && !below.has(n.id)) {
        below.add(n.id);
        grew = true;
      }
    }
  }
  const out: (string | null)[] = [];
  if (canManageStructure(actor, null, nodes)) out.push(null);
  for (const n of nodes) if (!below.has(n.id) && canManageStructure(actor, n.id, nodes)) out.push(n.id);
  return out;
}

/** Roles, reporting lines, teams and space settings belong to the coordinator. */
export function canManagePeople(actor: Member): boolean {
  return actor.role === 'coordinator';
}

/** People `memberId` may report to: anyone except themselves and those below them. */
export function reportingCandidates(memberId: string, members: Member[]): Member[] {
  return members.filter((m) => m.id !== memberId && !isAncestor(members, memberId, m.id));
}

/** People the actor may give a task to. */
export function assignableOwners(actor: Member, members: Member[], space: Space): Member[] {
  return members.filter((m) => canCreateTask(actor, m.id, members, space));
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
  if (!actor.nodeId || !byId.has(actor.nodeId)) {
    for (const n of nodes) if (canEditNode(actor, n.id, nodes)) visible.add(n.id);
    return visible;
  }

  const climb = (startId: string, onNode: (id: string) => void) => {
    const seen = new Set<string>();
    let current: string | null = startId;
    while (current && byId.has(current) && !seen.has(current)) {
      onNode(current);
      seen.add(current);
      current = byId.get(current)?.parentId ?? null;
    }
  };

  // Teams the actor may edit (they head it or something above it) are always visible.
  for (const n of nodes) if (canEditNode(actor, n.id, nodes)) visible.add(n.id);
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

/** Adding, renaming and removing checklist items needs full rights on the task. */
export function canManageChecklist(actor: Member, task: Task, members: Member[]): boolean {
  return taskEditRight(actor, task, members) === 'full';
}

/** Ticking items, and attaching files, needs any right to edit the task. */
export function canWorkOnTask(actor: Member, task: Task, members: Member[]): boolean {
  return taskEditRight(actor, task, members) !== 'none';
}

/** A file can be removed by whoever uploaded it, or by someone with full rights on the task. */
export function canRemoveAttachment(actor: Member, task: Task, uploadedBy: string | null, members: Member[]): boolean {
  return uploadedBy === actor.id || taskEditRight(actor, task, members) === 'full';
}
