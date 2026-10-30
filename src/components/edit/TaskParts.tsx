'use client';

import { useState, type KeyboardEvent } from 'react';
import { canManageChecklist, canRemoveAttachment, canWorkOnTask } from '@/lib/permissions';
import type { Task } from '@/lib/types';
import { LIMITS, parseChecklistText } from '@/lib/validate';
import { fileSize } from '@/lib/views';
import { Icon } from '../Icon';
import { useEdit } from './EditContext';

/** A task's checklist and files. Changes here save straight away, separately from the task's Save button. */
export function TaskParts({ task }: { task: Task }) {
  const { snapshot, editor } = useEdit();
  const { me, members } = snapshot;
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const items = snapshot.checklist.filter((c) => c.taskId === task.id).sort((a, b) => a.sort - b.sort);
  const files = snapshot.attachments.filter((a) => a.taskId === task.id);
  const manage = canManageChecklist(me, task, members);
  const work = canWorkOnTask(me, task, members);
  const nameOf = (id: string | null) => (id ? (members.find((m) => m.id === id)?.name ?? 'someone') : 'someone');

  const report = (r: { ok: boolean; error?: string }) => setError(r.ok ? null : (r.error ?? 'That was not saved. Please try again.'));

  async function addItem() {
    const parsed = parseChecklistText(text);
    if (!parsed.ok) return setError(parsed.error);
    const r = await editor.addChecklistItem(task.id, parsed.value);
    report(r);
    if (r.ok) setText('');
  }

  function onItemKey(e: KeyboardEvent<HTMLInputElement>) {
    // Inside the task's form, Enter would save the whole task; here it adds the item.
    if (e.key === 'Enter') {
      e.preventDefault();
      void addItem();
    }
  }

  async function upload(list: FileList | null) {
    const file = list?.[0];
    if (!file) return;
    setUploading(true);
    report(await editor.addAttachment(task.id, file));
    setUploading(false);
  }

  async function openFile(id: string) {
    const file = files.find((f) => f.id === id);
    if (!file) return;
    const url = await editor.attachmentUrl(file);
    if (url) window.open(url, '_blank', 'noopener');
    else setError('That file could not be opened. Refresh and try again.');
  }

  const done = items.filter((c) => c.done).length;
  if (!manage && !work && items.length === 0 && files.length === 0) return null;

  return (
    <>
      <div className="field">
        <div className="fieldHead">
          <span className="label">Checklist</span>
          {items.length > 0 && (
            <span className="label">
              {done} of {items.length} done
            </span>
          )}
        </div>
        {items.length > 0 && (
          <ul className="subList">
            {items.map((c) => (
              <li key={c.id}>
                <label className="grow">
                  <input
                    type="checkbox"
                    checked={c.done}
                    disabled={!work}
                    onChange={async (e) => report(await editor.setChecklistItemDone(c.id, e.target.checked))}
                  />
                  <span className={c.done ? 'ticked' : ''}>{c.text}</span>
                </label>
                {manage && (
                  <button type="button" className="iconButton" onClick={async () => report(await editor.deleteChecklistItem(c.id))}>
                    <Icon name="close" size={16} label={`Remove “${c.text}”`} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {manage ? (
          <div className="addRow">
            <input
              aria-label="New checklist item"
              placeholder="Add a step, e.g. get the second quote"
              value={text}
              maxLength={LIMITS.item}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onItemKey}
            />
            <button type="button" className="button secondary" onClick={addItem} disabled={!text.trim()}>
              <Icon name="plus" size={18} />
              Add
            </button>
          </div>
        ) : (
          work && items.length > 0 && <span className="hint">You can tick steps off. Adding or changing steps is up to whoever gave you the task.</span>
        )}
      </div>

      <div className="field">
        <span className="label">Files and photos</span>
        {files.length > 0 && (
          <ul className="subList">
            {files.map((f) => (
              <li key={f.id}>
                <span className="grow">
                  <button type="button" className="link" onClick={() => openFile(f.id)}>
                    {f.name}
                  </button>
                  <br />
                  <span className="fileMeta">
                    {fileSize(f.sizeBytes)} · {nameOf(f.uploadedByMemberId)}
                  </span>
                </span>
                {canRemoveAttachment(me, task, f.uploadedByMemberId, members) && (
                  <button type="button" className="iconButton" onClick={async () => report(await editor.deleteAttachment(f.id))}>
                    <Icon name="trash" size={16} label={`Remove ${f.name}`} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {work && (
          <label className={`button secondary fileInput${uploading ? ' disabled' : ''}`}>
            <Icon name="clip" size={18} />
            {uploading ? 'Uploading…' : 'Add a file or photo'}
            <input type="file" disabled={uploading} onChange={(e) => upload(e.target.files)} />
          </label>
        )}
        <span className="hint">
          Up to 10 MB each.
          {snapshot.demo ? ' In the demo, files stay in this browser tab and are not uploaded.' : ' Only people who can see this task can open them.'}
        </span>
      </div>
      {error && (
        <p className="formError" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
