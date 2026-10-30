export type Role = 'coordinator' | 'head' | 'sub_head' | 'member';
export type TaskStatus = 'todo' | 'doing' | 'done' | 'blocked';
export type TaskSize = 'S' | 'M' | 'L';
export type Health = 'ok' | 'risk' | 'blocked';
export type TreeVisibility = 'heads' | 'team';

export interface Space {
  id: string;
  name: string;
  eventDate: string | null; // YYYY-MM-DD
  treeVisibility: TreeVisibility;
  membersCanSelfCreate: boolean;
  inviteCode: string;
  /** Quiet hours and the morning summary follow this zone, e.g. Asia/Kolkata. */
  timezone: string;
}

export interface Member {
  id: string;
  spaceId: string;
  userId: string | null;
  name: string;
  role: Role;
  /** The member directly above this one. Authority runs up this chain. */
  parentMemberId: string | null;
  /** The team or sub-team this member belongs to. */
  nodeId: string | null;
}

/** A team or sub-team. Top-level nodes (parentId null) hang off the event. */
export interface TreeNode {
  id: string;
  spaceId: string;
  parentId: string | null;
  name: string;
  headMemberId: string | null;
  sort: number;
}

export interface Task {
  id: string;
  spaceId: string;
  nodeId: string;
  title: string;
  notes: string | null;
  ownerMemberId: string | null;
  createdByMemberId: string | null;
  size: TaskSize;
  status: TaskStatus;
  dueAt: string | null; // YYYY-MM-DD
  blockedReason: string | null;
  /** On the open board, waiting for someone to claim it. */
  openToClaim: boolean;
  doneAt: string | null;
}

/** `nodeId` cannot finish until `waitsOnNodeId` does. */
export interface NodeDependency {
  id: string;
  spaceId: string;
  nodeId: string;
  waitsOnNodeId: string;
  note: string | null;
}

/** One line of a task's checklist. */
export interface ChecklistItem {
  id: string;
  taskId: string;
  spaceId: string;
  text: string;
  done: boolean;
  sort: number;
}

/** A file or photo attached to a task. `path` is where it sits in storage. */
export interface Attachment {
  id: string;
  taskId: string;
  spaceId: string;
  path: string;
  name: string;
  sizeBytes: number;
  mime: string;
  uploadedByMemberId: string | null;
  createdAt: string;
}
