'use client';

import { useState, type FormEvent } from 'react';
import { canChangeNode, canEditNode, moveTargets } from '@/lib/permissions';
import { descendantIds } from '@/lib/tree';
import { LIMITS, parseDependencyInput, parseNodeInput } from '@/lib/validate';
import { Icon } from '../Icon';
import { useEdit } from './EditContext';
import { memberOptions, nodeOptions, nodePath } from './labels';
import { FormError, Modal } from './Modal';

/** Adding a team, at the top level or under another team. */
export function AddNodeDialog({ parentId, onClose }: { parentId: string | null; onClose: () => void }) {
  const { snapshot, nodes, editor, notify } = useEdit();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = parseNodeInput({ name: form.get('name'), parentId, headMemberId: form.get('head') });
    if (!input.ok) return setError(input.error);
    setBusy(true);
    const result = await editor.addNode(input.value);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    notify(`Added ${input.value.name}`);
    onClose();
  }

  const where = parentId ? nodePath(nodes, parentId) : snapshot.space.name;
  return (
    <Modal
      title={parentId ? 'Add a sub-team' : 'Add a team'}
      eyebrow={`Under ${where}`}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="label">Name</span>
        <input name="name" required maxLength={LIMITS.name} autoFocus data-autofocus placeholder={parentId ? 'Lighting' : 'Security'} />
      </label>
      <label className="field">
        <span className="label">Head</span>
        <select name="head" defaultValue="">
          <option value="">No head yet</option>
          {memberOptions(snapshot.members, snapshot.me.id).map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="hint">The head and everyone above them can add tasks and sub-teams here.</span>
      </label>
      <FormError error={error} />
    </Modal>
  );
}

/** Renaming, moving, changing the head, links and deleting, each shown only to people allowed to do it. */
export function EditNodeDialog({ nodeId, onClose }: { nodeId: string; onClose: () => void }) {
  const { snapshot, nodes, editor, notify } = useEdit();
  const node = nodes.find((n) => n.id === nodeId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [waitsOn, setWaitsOn] = useState('');
  const [note, setNote] = useState('');

  if (!node) {
    return (
      <Modal title="Team not found" onClose={onClose}>
        <p className="muted">This team was deleted or moved somewhere you cannot see.</p>
      </Modal>
    );
  }

  const me = snapshot.me;
  const canChange = canChangeNode(me, node, nodes);
  const canLink = canEditNode(me, node.id, nodes);
  const targets = canChange ? moveTargets(me, node, nodes) : [];
  const below = descendantIds(nodes, node.id);
  const taskCount = snapshot.tasks.filter((t) => t.nodeId === node.id || below.includes(t.nodeId)).length;
  const links = snapshot.deps.filter((d) => d.nodeId === node.id);
  const linkable = nodeOptions(nodes).filter((o) => o.id !== node.id && !links.some((d) => d.waitsOnNodeId === o.id));
  const above = node.parentId ? nodePath(nodes, node.parentId) : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canChange) return onClose();
    const form = new FormData(e.currentTarget);
    const parent = String(form.get('parent') ?? '');
    const input = parseNodeInput({ name: form.get('name'), parentId: parent === '__top' ? null : parent, headMemberId: form.get('head') });
    if (!input.ok) return setError(input.error);
    setBusy(true);
    const result = await editor.updateNode(node!.id, input.value);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    notify(`Saved ${input.value.name}`);
    onClose();
  }

  async function addLink() {
    const input = parseDependencyInput({ nodeId: node!.id, waitsOnNodeId: waitsOn, note });
    if (!input.ok) return setError(input.error);
    setError(null);
    const result = await editor.addDependency(input.value);
    if (!result.ok) return setError(result.error);
    setWaitsOn('');
    setNote('');
  }

  async function removeLink(id: string) {
    setError(null);
    const result = await editor.removeDependency(id);
    if (!result.ok) setError(result.error);
  }

  async function remove() {
    setBusy(true);
    const result = await editor.deleteNode(node!.id);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    notify(`Deleted ${node!.name}`);
    onClose();
  }

  return (
    <Modal
      title={node.name}
      eyebrow={above ? `Team under ${above}` : 'Top-level team'}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {canChange && !confirmDelete && (
            <button type="button" className="button quiet" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" size={18} />
              Delete team
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            {canChange ? 'Cancel' : 'Close'}
          </button>
          {canChange && (
            <button type="submit" className="button" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          )}
        </>
      }
    >
      {canChange ? (
        <>
          <label className="field">
            <span className="label">Name</span>
            <input name="name" required maxLength={LIMITS.name} defaultValue={node.name} />
          </label>
          <div className="fieldRow">
            <label className="field">
              <span className="label">Sits under</span>
              <select name="parent" defaultValue={node.parentId ?? '__top'}>
                {targets.includes(null) && <option value="__top">Top level ({snapshot.space.name})</option>}
                {nodeOptions(nodes, targets).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Head</span>
              <select name="head" defaultValue={node.headMemberId ?? ''}>
                <option value="">No head yet</option>
                {memberOptions(snapshot.members, me.id).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      ) : (
        <div className="readOnly">
          <span>
            Head: <b>{node.headMemberId ? (snapshot.members.find((m) => m.id === node.headMemberId)?.name ?? 'Someone') : 'No head yet'}</b>
          </span>
          <span className="rule">
            Renaming, moving or deleting this team, and choosing its head, is up to {above ? `whoever runs ${above}` : 'the coordinator'}.
          </span>
        </div>
      )}

      {canLink && (
        <div className="field">
          <span className="label">Waits on</span>
          {links.length > 0 && (
            <ul className="depList">
              {links.map((d) => (
                <li key={d.id}>
                  <span className="grow">
                    {nodePath(nodes, d.waitsOnNodeId)}
                    {d.note ? <span className="muted"> · {d.note}</span> : null}
                  </span>
                  <button type="button" className="iconButton" onClick={() => removeLink(d.id)}>
                    <Icon name="close" size={18} label={`Stop waiting on ${nodes.find((n) => n.id === d.waitsOnNodeId)?.name ?? 'that team'}`} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="depAdd">
            <select aria-label="Team this one waits on" value={waitsOn} onChange={(e) => setWaitsOn(e.target.value)}>
              <option value="">Pick a team…</option>
              {linkable.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <input aria-label="Why (optional)" placeholder="Why (optional)" value={note} maxLength={LIMITS.note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="button secondary" onClick={addLink} disabled={!waitsOn}>
              <Icon name="plus" size={18} />
              Add
            </button>
          </div>
          <span className="hint">A team that waits on a blocked team shows as at risk.</span>
        </div>
      )}

      {confirmDelete && (
        <div className="danger" role="group" aria-label="Confirm delete">
          <b>
            Delete {node.name}
            {below.length > 0 ? `, its ${below.length} ${below.length === 1 ? 'sub-team' : 'sub-teams'}` : ''} and {taskCount}{' '}
            {taskCount === 1 ? 'task' : 'tasks'}?
          </b>
          <span>This cannot be undone. People in these teams stay in the space without a team.</span>
          <div className="buttonRow">
            <button type="button" className="button danger" onClick={remove} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete for good'}
            </button>
            <button type="button" className="button secondary" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      <FormError error={error} />
    </Modal>
  );
}
