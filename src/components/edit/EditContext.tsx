'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import * as A from '@/app/spaces/edit-actions';
import * as E from '@/lib/edits';
import * as R from '@/lib/requests';
import { applyTemplate, TEMPLATES, type TemplateKey } from '@/lib/templates';
import * as D from '@/lib/eventDay';
import type { Applied, EditOutcome, Editor } from '@/lib/edits';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { createClient } from '@/lib/supabase/client';
import { parseAttachment, safeFileName } from '@/lib/validate';
import type { TreeNode } from '@/lib/types';
import type { AlertsApi } from '../alerts/useAlerts';
import type { ChatApi } from '../chat/useChat';

/** Which form is open. */
export type DialogState =
  | { kind: 'addNode'; parentId: string | null }
  | { kind: 'editNode'; nodeId: string }
  | { kind: 'addTask'; nodeId: string; openBoard?: boolean }
  | { kind: 'task'; taskId: string }
  | { kind: 'settings' }
  | { kind: 'people' }
  | { kind: 'alerts' }
  | { kind: 'search' }
  | { kind: 'shortcuts' }
  | { kind: 'runItem'; id: string | null }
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
  chat: ChatApi;
  alerts: AlertsApi;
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
        addChecklistItem: (taskId, text) => local((s) => E.addChecklistItem(s, taskId, text)),
        setChecklistItemDone: (id, isDone) => local((s) => E.setChecklistItemDone(s, id, isDone)),
        deleteChecklistItem: (id) => local((s) => E.deleteChecklistItem(s, id)),
        addAttachment: async (taskId, file) => {
          const input = parseAttachment(file);
          if (!input.ok) return input;
          // The demo keeps the file in this browser tab only.
          return local((s) => E.addAttachment(s, taskId, input.value, URL.createObjectURL(file)));
        },
        deleteAttachment: (id) => local((s) => E.deleteAttachment(s, id)),
        attachmentUrl: async (a) => a.path,
        askRequest: async (raw) => {
          const input = R.parseRequestInput(raw);
          return input.ok ? local((s) => R.askRequest(s, input.value)) : input;
        },
        decideRequest: (id, approve, note, newOwnerId) => local((s) => R.decideRequest(s, id, approve, note, newOwnerId)),
        withdrawRequest: (id) => local((s) => R.withdrawRequest(s, id)),
        applyTemplate: async (key) => (key in TEMPLATES ? local((s) => applyTemplate(s, key as TemplateKey)) : { ok: false, error: 'That template was not recognised.' }),
        addRunItem: async (raw) => {
          const input = D.parseRunInput(raw, demoRef.current.space.timezone);
          return input.ok ? local((s) => D.addRunItem(s, input.value)) : input;
        },
        updateRunItem: async (id, raw) => {
          const input = D.parseRunInput(raw, demoRef.current.space.timezone);
          return input.ok ? local((s) => D.updateRunItem(s, id, input.value)) : input;
        },
        deleteRunItem: (id) => local((s) => D.deleteRunItem(s, id)),
        setRunStatus: (id, status, note) => local((s) => D.setRunStatus(s, id, status, note)),
        setMyPhone: (phone) => local((s) => D.setMyPhone(s, phone)),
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
      addChecklistItem: (taskId, text) => real(() => A.addChecklistItemAction(spaceId, taskId, text)),
      setChecklistItemDone: (id, isDone) => real(() => A.setChecklistItemDoneAction(spaceId, id, isDone)),
      deleteChecklistItem: (id) => real(() => A.deleteChecklistItemAction(spaceId, id)),
      addAttachment: async (taskId, file) => {
        const input = parseAttachment(file);
        if (!input.ok) return input;
        try {
          // Upload straight from the browser; storage's own rules check the person may.
          const storage = createClient().storage.from('attachments');
          const path = `${spaceId}/${taskId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
          const up = await storage.upload(path, file, { contentType: input.value.mime, upsert: false });
          if (up.error) return { ok: false, error: 'The file could not be uploaded. Check your connection, or ask the people above you for access.' };
          const meta = { name: file.name, size: file.size, type: file.type };
          const result = await real(() => A.recordAttachmentAction(spaceId, taskId, path, meta));
          if (!result.ok) await storage.remove([path]);
          return result;
        } catch {
          return OFFLINE;
        }
      },
      deleteAttachment: (id) => real(() => A.deleteAttachmentAction(spaceId, id)),
      askRequest: (raw) => real(() => A.askRequestAction(spaceId, raw)),
      decideRequest: (id, approve, note, newOwnerId) => real(() => A.decideRequestAction(spaceId, id, approve, note, newOwnerId)),
      withdrawRequest: (id) => real(() => A.withdrawRequestAction(spaceId, id)),
      applyTemplate: (key) => real(() => A.applyTemplateAction(spaceId, key)),
      addRunItem: (raw) => real(() => A.addRunItemAction(spaceId, raw)),
      updateRunItem: (id, raw) => real(() => A.updateRunItemAction(spaceId, id, raw)),
      deleteRunItem: (id) => real(() => A.deleteRunItemAction(spaceId, id)),
      setRunStatus: (id, status, note) => real(() => A.setRunStatusAction(spaceId, id, status, note)),
      setMyPhone: (phone) => real(() => A.setMyPhoneAction(spaceId, phone)),
      attachmentUrl: async (a) => {
        const { data } = await createClient().storage.from('attachments').createSignedUrl(a.path, 300);
        return data?.signedUrl ?? null;
      },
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
