'use client';

import { useMemo, useState } from 'react';
import { searchSpace, type SearchHit } from '@/lib/search';
import { useEdit } from './edit/EditContext';
import { Modal } from './edit/Modal';
import { Icon } from './Icon';

const HEADINGS: Record<SearchHit['kind'], string> = { task: 'Tasks', team: 'Teams', person: 'People', message: 'Group messages' };

/** Search what this person can see. Private messages are left out on purpose. */
export function SearchDialog({ onClose, onTeam }: { onClose: () => void; onTeam: (nodeId: string) => void }) {
  const { snapshot, chat, open } = useEdit();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchSpace(snapshot, chat.state, query), [snapshot, chat.state, query]);
  const total = Object.values(results).reduce((n, r) => n + r.length, 0);

  function go(hit: SearchHit) {
    if (hit.kind === 'task') return open({ kind: 'task', taskId: hit.id });
    onClose();
    if (hit.kind === 'team') onTeam(hit.id);
    else if (hit.kind === 'person') window.location.hash = hit.id === snapshot.me.id ? 'my-day' : `chats:dm:${hit.id}`;
    else window.location.hash = `chats:group:${hit.groupId}`;
  }

  return (
    <Modal title="Search" eyebrow={snapshot.space.name} onClose={onClose} wide>
      <label className="field searchField">
        <span className="sr-only">Search tasks, teams, people and group messages</span>
        <Icon name="search" size={18} />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tasks, teams, people and group messages"
          enterKeyHint="search"
        />
      </label>
      {query.trim().length >= 2 && total === 0 && <p className="muted">Nothing you can see matches “{query.trim()}”.</p>}
      {(Object.keys(HEADINGS) as SearchHit['kind'][]).map(
        (kind) =>
          results[kind].length > 0 && (
            <section key={kind} className="searchGroup" aria-label={HEADINGS[kind]}>
              <h3 className="label">{HEADINGS[kind]}</h3>
              <ul>
                {results[kind].map((hit) => (
                  <li key={`${kind}-${hit.id}`}>
                    <button type="button" onClick={() => go(hit)}>
                      <span className="t">{hit.title}</span>
                      <span className="d">
                        {hit.detail}
                        {hit.kind === 'person' && hit.id !== snapshot.me.id && ' · message privately'}
                        {hit.kind === 'task' && hit.task.status === 'done' && ' · done'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      <p className="hint">
        Private messages are never searched: they are encrypted, and only your device and the other person’s can read them. Search finds only what
        you are allowed to see.
      </p>
    </Modal>
  );
}
