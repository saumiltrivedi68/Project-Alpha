'use client';

import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { fold, searchSpace, type SearchHit } from '@/lib/search';
import { useEdit } from './edit/EditContext';
import { Modal } from './edit/Modal';
import { Icon, type IconName } from './Icon';

const HEADINGS: Record<SearchHit['kind'], string> = { task: 'Tasks', team: 'Teams', person: 'People', message: 'Group messages' };

/** Something the command bar can do: start a task, open a view, switch the theme. */
export interface Command {
  id: string;
  label: string;
  icon: IconName;
  /** The keyboard shortcut, shown on the right. */
  hint?: string;
  /** Other words that should find it. */
  keywords?: string;
  run: () => void;
}

/** Commands whose label or keywords hold every word typed, best first. */
export function matchCommands(commands: Command[], query: string): Command[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (words.length === 0) return commands;
  return commands
    .map((c) => {
      const label = fold(c.label);
      const hay = `${label} ${fold(c.keywords ?? '')}`;
      if (!words.every((w) => hay.includes(w))) return null;
      const rank = label.startsWith(words.join(' ')) ? 0 : words.every((w) => label.split(' ').some((p) => p.startsWith(w))) ? 1 : 2;
      return { c, rank };
    })
    .filter((x): x is { c: Command; rank: number } => x !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.c);
}

/** Up and down arrows move between the results; Enter in the box opens the first one. */
function moveFocus(e: KeyboardEvent<HTMLElement>, root: HTMLElement | null) {
  if (!root || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
  const items = [...root.querySelectorAll<HTMLButtonElement>('button[data-hit]')];
  if (items.length === 0) return;
  e.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = e.key === 'ArrowDown' ? (at + 1) % items.length : at <= 0 ? -1 : at - 1;
  if (next === -1) root.querySelector<HTMLInputElement>('input[type=search]')?.focus();
  else items[next].focus();
}

/** Search what this person can see, and run commands. Private messages are left out on purpose. */
export function SearchDialog({ onClose, onTeam, commands = [] }: { onClose: () => void; onTeam: (nodeId: string) => void; commands?: Command[] }) {
  const { snapshot, chat, open } = useEdit();
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchSpace(snapshot, chat.state, query), [snapshot, chat.state, query]);
  const total = Object.values(results).reduce((n, r) => n + r.length, 0);
  const typed = query.trim().length > 0;
  const actions = useMemo(() => {
    const found = matchCommands(commands, query);
    return typed ? found.slice(0, 5) : found.filter((c) => !c.id.startsWith('go-') && !c.id.startsWith('theme-')).slice(0, 6);
  }, [commands, query, typed]);
  const jumps = typed ? [] : commands.filter((c) => c.id.startsWith('go-'));

  function go(hit: SearchHit) {
    if (hit.kind === 'task') return open({ kind: 'task', taskId: hit.id });
    onClose();
    if (hit.kind === 'team') onTeam(hit.id);
    else if (hit.kind === 'person') window.location.hash = hit.id === snapshot.me.id ? 'my-day' : `chats:dm:${hit.id}`;
    else window.location.hash = `chats:group:${hit.groupId}`;
  }
  function run(c: Command) {
    onClose();
    c.run();
  }

  const commandList = (title: string, list: Command[]) =>
    list.length > 0 && (
      <section className="searchGroup" aria-label={title}>
        <h3 className="label">{title}</h3>
        <ul>
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" data-hit className="commandItem" onClick={() => run(c)}>
                <Icon name={c.icon} size={16} />
                <span className="t">{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <Modal title="Search" eyebrow={snapshot.space.name} onClose={onClose} wide>
      <div className="palette" ref={root} onKeyDown={(e) => moveFocus(e, root.current)}>
        <label className="field searchField">
          <span className="sr-only">Search tasks, teams, people and group messages, or type a command</span>
          <Icon name="search" size={18} />
          <input
            type="search"
            autoFocus
            data-autofocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              root.current?.querySelector<HTMLButtonElement>('button[data-hit]')?.click();
            }}
            placeholder="Search, or type a command"
            enterKeyHint="search"
          />
        </label>
        {commandList(typed ? 'Actions' : 'Quick actions', actions)}
        {commandList('Go to', jumps)}
        {query.trim().length >= 2 && total === 0 && actions.length === 0 && <p className="muted">Nothing you can see matches “{query.trim()}”.</p>}
        {(Object.keys(HEADINGS) as SearchHit['kind'][]).map(
          (kind) =>
            results[kind].length > 0 && (
              <section key={kind} className="searchGroup" aria-label={HEADINGS[kind]}>
                <h3 className="label">{HEADINGS[kind]}</h3>
                <ul>
                  {results[kind].map((hit) => (
                    <li key={`${kind}-${hit.id}`}>
                      <button type="button" data-hit onClick={() => go(hit)}>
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
          you are allowed to see. Use the arrow keys and Enter to pick a result.
        </p>
      </div>
    </Modal>
  );
}

/** What the keyboard can do. Opened with "?". */
export function ShortcutsDialog({ views, canAddTask, onClose }: { views: string[]; canAddTask: boolean; onClose: () => void }) {
  const rows: [string[], string][] = [
    [['/'], 'Search'],
    [['Ctrl', 'K'], 'Search and commands (⌘ K on a Mac)'],
    ...(canAddTask ? ([[['C'], 'New task']] as [string[], string][]) : []),
    ...views.map((v, i): [string[], string] => [[String(i + 1)], `Go to ${v}`]),
    [['['], 'Collapse or expand the sidebar'],
    [['Esc'], 'Close a dialog or the team details'],
    [['?'], 'This list'],
  ];
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <dl className="keyList">
        {rows.map(([k, what]) => (
          <div key={what}>
            <dt>
              {k.map((x) => (
                <kbd key={x}>{x}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">Shortcuts wait while you are typing in a box, so they never get in the way of a message.</p>
    </Modal>
  );
}
