import type { Role, TaskSize, TaskStatus, TreeVisibility } from './types';

/**
 * Checks for everything the editing forms send. The server runs these on
 * input it cannot trust; the demo runs the same ones, so both give the same
 * answers. The database enforces the same limits again.
 */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (error: string): Result<never> => ({ ok: false, error });

export interface NodeInput {
  name: string;
  parentId: string | null;
  headMemberId: string | null;
}

export interface TaskInput {
  nodeId: string;
  title: string;
  notes: string | null;
  /** Null with openToClaim puts the task on the open board. */
  ownerMemberId: string | null;
  openToClaim: boolean;
  dueAt: string | null;
  size: TaskSize;
  status: TaskStatus;
  blockedReason: string | null;
}

/** What someone with status-only rights may change. */
export interface TaskStatusInput {
  status: TaskStatus;
  blockedReason: string | null;
  notes: string | null;
}

export interface MemberInput {
  role: Role;
  parentMemberId: string | null;
  nodeId: string | null;
}

export interface SpaceSettingsInput {
  name: string;
  /** YYYY-MM-DD, or null for no date yet. */
  eventDate: string | null;
  treeVisibility: TreeVisibility;
  membersCanSelfCreate: boolean;
}

export interface DependencyInput {
  nodeId: string;
  waitsOnNodeId: string;
  note: string | null;
}

export const LIMITS = { name: 120, spaceName: 120, title: 200, notes: 4000, reason: 300, note: 200, item: 200, fileBytes: 10 * 1024 * 1024 } as const;

const ROLES: readonly Role[] = ['coordinator', 'head', 'sub_head', 'member'];
const SIZES: readonly TaskSize[] = ['S', 'M', 'L'];
const STATUSES: readonly TaskStatus[] = ['todo', 'doing', 'done', 'blocked'];
const VISIBILITIES: readonly TreeVisibility[] = ['heads', 'team'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const optionalText = (v: unknown): string | null => text(v) || null;
const id = (v: unknown): string | null => (typeof v === 'string' && ID.test(v) ? v : null);
/** Empty or missing means none; anything else must be a well-formed id. */
const badOptionalId = (v: unknown): boolean => v != null && v !== '' && !id(v);

/** A real calendar date in YYYY-MM-DD, or null. */
export function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function parseNodeInput(raw: unknown): Result<NodeInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const name = text(raw.name);
  if (!name) return fail('Give the team a name.');
  if (name.length > LIMITS.name) return fail(`Keep the name under ${LIMITS.name} characters.`);
  if (badOptionalId(raw.parentId)) return fail('That parent team was not recognised.');
  if (badOptionalId(raw.headMemberId)) return fail('That person was not recognised.');
  return ok({ name, parentId: id(raw.parentId), headMemberId: id(raw.headMemberId) });
}

export function parseTaskInput(raw: unknown): Result<TaskInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const nodeId = id(raw.nodeId);
  if (!nodeId) return fail('Pick the team this task belongs to.');
  const title = text(raw.title);
  if (!title) return fail('Give the task a title.');
  if (title.length > LIMITS.title) return fail(`Keep the title under ${LIMITS.title} characters.`);
  const status = STATUSES.find((s) => s === raw.status);
  if (!status) return fail('Pick a status.');
  const size = SIZES.find((s) => s === raw.size);
  if (!size) return fail('Pick a size: S, M or L.');
  const openToClaim = raw.openToClaim === true;
  const ownerMemberId = openToClaim ? null : id(raw.ownerMemberId);
  if (!openToClaim && !ownerMemberId) return fail('Pick who owns this task, or put it on the open board.');
  const dueRaw = text(raw.dueAt);
  if (dueRaw && !isDate(dueRaw)) return fail('That due date does not look right.');
  const shared = parseStatusFields(raw, status);
  if (!shared.ok) return shared;
  return ok({ nodeId, title, ownerMemberId, openToClaim, dueAt: dueRaw || null, size, status, ...shared.value });
}

export function parseTaskStatusInput(raw: unknown): Result<TaskStatusInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const status = STATUSES.find((s) => s === raw.status);
  if (!status) return fail('Pick a status.');
  const shared = parseStatusFields(raw, status);
  if (!shared.ok) return shared;
  return ok({ status, ...shared.value });
}

function parseStatusFields(raw: Raw, status: TaskStatus): Result<{ blockedReason: string | null; notes: string | null }> {
  const reason = optionalText(raw.blockedReason);
  if (status === 'blocked' && !reason) return fail('Say what the task is waiting on, so the people above you can help.');
  if (reason && reason.length > LIMITS.reason) return fail(`Keep the reason under ${LIMITS.reason} characters.`);
  const notes = optionalText(raw.notes);
  if (notes && notes.length > LIMITS.notes) return fail(`Keep notes under ${LIMITS.notes} characters.`);
  return ok({ blockedReason: status === 'blocked' ? reason : null, notes });
}

export function parseMemberInput(raw: unknown): Result<MemberInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const role = ROLES.find((r) => r === raw.role);
  if (!role) return fail('Pick a role.');
  if (badOptionalId(raw.parentMemberId)) return fail('That person was not recognised.');
  if (badOptionalId(raw.nodeId)) return fail('That team was not recognised.');
  return ok({ role, parentMemberId: id(raw.parentMemberId), nodeId: id(raw.nodeId) });
}

export function parseSpaceSettings(raw: unknown): Result<SpaceSettingsInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const treeVisibility = VISIBILITIES.find((v) => v === raw.treeVisibility);
  if (!treeVisibility) return fail('Pick who can see the tree.');
  if (typeof raw.membersCanSelfCreate !== 'boolean') return fail('Say whether members can add their own tasks.');
  const name = text(raw.name);
  if (!name) return fail('Give the space a name.');
  if (name.length > LIMITS.spaceName) return fail(`Keep the name under ${LIMITS.spaceName} characters.`);
  const date = text(raw.eventDate);
  if (date && !isDate(date)) return fail('That event date did not look right.');
  return ok({ name, eventDate: date || null, treeVisibility, membersCanSelfCreate: raw.membersCanSelfCreate });
}

export function parseDependencyInput(raw: unknown): Result<DependencyInput> {
  if (!isObject(raw)) return fail('Something went wrong with the form. Please try again.');
  const nodeId = id(raw.nodeId);
  const waitsOnNodeId = id(raw.waitsOnNodeId);
  if (!nodeId || !waitsOnNodeId) return fail('Pick the team this one waits on.');
  if (nodeId === waitsOnNodeId) return fail('A team cannot wait on itself.');
  const note = optionalText(raw.note);
  if (note && note.length > LIMITS.note) return fail(`Keep the note under ${LIMITS.note} characters.`);
  return ok({ nodeId, waitsOnNodeId, note });
}

export function parseChecklistText(raw: unknown): Result<string> {
  const value = text(raw);
  if (!value) return fail('Write what needs doing.');
  if (value.length > LIMITS.item) return fail(`Keep each item under ${LIMITS.item} characters.`);
  return ok(value);
}

export interface AttachmentInput {
  name: string;
  sizeBytes: number;
  mime: string;
}

/** Checks a chosen file before it is uploaded. The bucket enforces the same size limit. */
export function parseAttachment(raw: { name: string; size: number; type: string }): Result<AttachmentInput> {
  const name = raw.name.trim().slice(0, 200) || 'file';
  if (raw.size <= 0) return fail('That file is empty.');
  if (raw.size > LIMITS.fileBytes) return fail('Files can be up to 10 MB. Try a smaller photo or a PDF.');
  return ok({ name, sizeBytes: raw.size, mime: raw.type || 'application/octet-stream' });
}

/** A storage-safe file name: letters, digits, dot, dash and underscore. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+/, '');
  return cleaned.slice(-80) || 'file';
}
