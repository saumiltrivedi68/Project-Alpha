'use client';

import { useState, type FormEvent } from 'react';
import { reportingCandidates } from '@/lib/permissions';
import type { Member, Role, TreeVisibility } from '@/lib/types';
import { parseMemberInput, parseSpaceSettings } from '@/lib/validate';
import { useEdit } from './EditContext';
import { nodeOptions, ROLE_LABEL } from './labels';
import { FormError, Modal } from './Modal';

/** Who can see the tree, and whether members may add their own tasks. Coordinator only. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { snapshot, editor, notify } = useEdit();
  const [name, setName] = useState(snapshot.space.name);
  const [eventDate, setEventDate] = useState(snapshot.space.eventDate ?? '');
  const [visibility, setVisibility] = useState<TreeVisibility>(snapshot.space.treeVisibility);
  const [selfCreate, setSelfCreate] = useState(snapshot.space.membersCanSelfCreate);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = parseSpaceSettings({ name, eventDate, treeVisibility: visibility, membersCanSelfCreate: selfCreate });
    if (!input.ok) return setError(input.error);
    setBusy(true);
    const result = await editor.updateSpace(input.value);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    notify('Settings saved');
    onClose();
  }

  return (
    <Modal
      title="Space settings"
      eyebrow={snapshot.space.name}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="fieldRow">
        <label className="field">
          <span className="label">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} data-autofocus />
        </label>
        <label className="field">
          <span className="label">Event date</span>
          <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          <span className="hint">The countdown, the calendar and event day count to this date. Leave it empty if it is not fixed yet.</span>
        </label>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label" style={{ marginBottom: 6 }}>
          Who can see the whole tree
        </legend>
        <label className="check">
          <input type="radio" name="visibility" checked={visibility === 'heads'} onChange={() => setVisibility('heads')} />
          <span>
            <b>Heads and the coordinator</b>
            Everyone else sees only their own team: the teams above it, and everything below it.
          </span>
        </label>
        <label className="check">
          <input type="radio" name="visibility" checked={visibility === 'team'} onChange={() => setVisibility('team')} />
          <span>
            <b>Everyone in the space</b>
            The whole tree, every team and its tasks, is visible to all members.
          </span>
        </label>
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={selfCreate} onChange={(e) => setSelfCreate(e.target.checked)} />
        <span>
          <b>Members can add tasks for themselves</b>
          Heads, sub-heads and the coordinator always can. Tasks for other people still come only from above.
        </span>
      </label>
      <FormError error={error} />
    </Modal>
  );
}

const ROLES: Role[] = ['coordinator', 'head', 'sub_head', 'member'];

function PersonRow({ member }: { member: Member }) {
  const { snapshot, nodes, editor, notify } = useEdit();
  const [role, setRole] = useState<Role>(member.role);
  const [boss, setBoss] = useState(member.parentMemberId ?? '');
  const [team, setTeam] = useState(member.nodeId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = role !== member.role || boss !== (member.parentMemberId ?? '') || team !== (member.nodeId ?? '');
  const bosses = reportingCandidates(member.id, snapshot.members).sort((a, b) => a.name.localeCompare(b.name));

  async function save() {
    const input = parseMemberInput({ role, parentMemberId: boss, nodeId: team });
    if (!input.ok) return setError(input.error);
    setBusy(true);
    const result = await editor.updateMember(member.id, input.value);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setError(null);
    notify(`Saved ${member.name}`);
  }

  const id = `person-${member.id}`;
  return (
    <div className="peopleRow">
      <span className="who">
        <b id={id}>
          {member.name}
          {member.id === snapshot.me.id ? ' (you)' : ''}
        </b>
      </span>
      <select aria-label={`Role for ${member.name}`} value={role} onChange={(e) => setRole(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <select aria-label={`${member.name} reports to`} value={boss} onChange={(e) => setBoss(e.target.value)}>
        <option value="">Nobody (top of the chain)</option>
        {bosses.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      <select aria-label={`Team for ${member.name}`} value={team} onChange={(e) => setTeam(e.target.value)}>
        <option value="">No team yet</option>
        {nodeOptions(nodes).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="button" className={`button small save${dirty ? '' : ' secondary'}`} disabled={!dirty || busy} onClick={save}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      {error && (
        <span className="rowError" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** Roles, reporting lines and teams for everyone. Coordinator only; each row saves on its own. */
export function PeopleDialog({ onClose }: { onClose: () => void }) {
  const { snapshot } = useEdit();
  const people = [...snapshot.members].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name));
  return (
    <Modal
      title="People"
      eyebrow={`${snapshot.space.name} · ${people.length} people`}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted" style={{ fontSize: 13 }}>
            Authority runs down the &quot;reports to&quot; line: people can give tasks to anyone below them.
          </span>
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div>
        <div className="peopleRow peopleHeadRow peopleHead" aria-hidden="true">
          <span>Name</span>
          <span>Role</span>
          <span>Reports to</span>
          <span>Team</span>
          <span />
        </div>
        {people.map((m) => (
          <PersonRow key={m.id} member={m} />
        ))}
      </div>
    </Modal>
  );
}
