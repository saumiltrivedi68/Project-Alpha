'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import * as A from '@/app/spaces/edit-actions';
import * as E from '@/lib/edits';
import type { Applied, EditOutcome, Editor } from '@/lib/edits';
import type { SpaceSnapshot } from '@/lib/snapshot';
import type { TreeNode } from '@/lib/types';

/** Which form is open. */
export type DialogState =
  | { kind: 'addNode'; parentId: string | null }
  | { kind: 'editNode'; nodeId: string }
  | { kind: 'addTask'; nodeId: string }
  | { kind: 'task'; taskId: string }
  | { kind: 'settings' }
  | { kind: 'people' }
  | null;

export interface EditContextValue {
  /** Everything loaded for this person, after any edits. */
  snapshot: SpaceSnapshot;
  /** The teams this person may see. */
  nodes: TreeNode[];
  editor: Editor;
  open: (dialog: DialogState) => void;
  /** A short "saved" message. */
  notify: (message: string) => void;
}

const Ctx = createContext<EditContextValue | null>(null);
export const EditProvider = Ctx.Provider;

export function useEdit(): EditContextValue {
  const value = useContext(Ctx);
  if (!value) throw new Error('useEdit must be used inside SpaceView');
  return value;
}

const OFFLINE: EditOutcome = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };

/**
 * The live snapshot and an editor for it. A real space writes through the
 * server actions and then reloads its data; the demo applies the same rules
 * to sample data kept in the browser, so nothing is saved.
 */
export function useSpaceEditor(initial: SpaceSnapshot): {
  snapshot: SpaceSnapshot;
  editor: Editor;
  viewAs: (memberId: string) => void;
} {
  const router = useRouter();
  const [demo, setDemo] = useState(initial);
  const demoRef = useRef(demo);
  const snapshot = initial.demo ? demo : initial;
  const spaceId = initial.space.id;

  const real = useCallback(
    async (call: () => Promise<EditOutcome>): Promise<EditOutcome> => {
      try {
        const result = await call();
        if (result.ok) router.refresh();
        return result;
      } catch {
        return OFFLINE;
      }
    },
    [router],
  );

  const local = useCallback(async (fn: (s: SpaceSnapshot) => Applied): Promise<EditOutcome> => {
    const result = fn(demoRef.current);
    if (!result.ok) return result;
    demoRef.current = result.snapshot;
    setDemo(result.snapshot);
    return { ok: true };
  }, []);

  const editor = useMemo<Editor>(() => {
    if (initial.demo) {
      return {
        addNode: (input) => local((s) => E.addNode(s, input)),
        updateNode: (id, input) => local((s) => E.updateNode(s, id, input)),
        deleteNode: (id) => local((s) => E.deleteNode(s, id)),
        addDependency: (input) => local((s) => E.addDependency(s, input)),
        removeDependency: (id) => local((s) => E.removeDependency(s, id)),
        addTask: (input) => local((s) => E.addTask(s, input)),
        updateTask: (id, input) => local((s) => E.updateTask(s, id, input)),
        updateTaskStatus: (id, input) => local((s) => E.updateTaskStatus(s, id, input)),
        deleteTask: (id) => local((s) => E.deleteTask(s, id)),
        claimTask: (id) => local((s) => E.claimTask(s, id)),
        updateMember: (id, input) => local((s) => E.updateMember(s, id, input)),
        updateSpace: (input) => local((s) => E.updateSpace(s, input)),
      };
    }
    return {
      addNode: (input) => real(() => A.addNodeAction(spaceId, input)),
      updateNode: (id, input) => real(() => A.updateNodeAction(spaceId, id, input)),
      deleteNode: (id) => real(() => A.deleteNodeAction(spaceId, id)),
      addDependency: (input) => real(() => A.addDependencyAction(spaceId, input)),
      removeDependency: (id) => real(() => A.removeDependencyAction(spaceId, id)),
      addTask: (input) => real(() => A.addTaskAction(spaceId, input)),
      updateTask: (id, input) => real(() => A.updateTaskAction(spaceId, id, input)),
      updateTaskStatus: (id, input) => real(() => A.updateTaskStatusAction(spaceId, id, input)),
      deleteTask: (id) => real(() => A.deleteTaskAction(spaceId, id)),
      claimTask: (id) => real(() => A.claimTaskAction(spaceId, id)),
      updateMember: (id, input) => real(() => A.updateMemberAction(spaceId, id, input)),
      updateSpace: (input) => real(() => A.updateSpaceAction(spaceId, input)),
    };
  }, [initial.demo, local, real, spaceId]);

  const viewAs = useCallback((memberId: string) => {
    const me = demoRef.current.members.find((m) => m.id === memberId);
    if (!me) return;
    demoRef.current = { ...demoRef.current, me };
    setDemo(demoRef.current);
  }, []);

  return { snapshot, editor, viewAs };
}
