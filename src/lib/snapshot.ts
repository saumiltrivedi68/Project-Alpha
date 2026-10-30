import type { Attachment, ChecklistItem, Member, NodeDependency, Space, Task, TaskRequest, TreeNode } from './types';

/** Everything one screen needs about one space, as seen by the signed-in member. */
export interface SpaceSnapshot {
  space: Space;
  /** The signed-in member. */
  me: Member;
  members: Member[];
  nodes: TreeNode[];
  /** Every task this person may read, including ones in teams their tree does not show (their own, the open board). */
  tasks: Task[];
  deps: NodeDependency[];
  checklist: ChecklistItem[];
  attachments: Attachment[];
  /** Requests this person sent, or may answer because they are above the asker. */
  requests: TaskRequest[];
  /** Today, YYYY-MM-DD, taken once on the server so server and browser agree. */
  today: string;
  /** True when the data is made-up sample data. */
  demo: boolean;
}
