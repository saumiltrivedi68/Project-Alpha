import { describe, expect, it } from 'vitest';
import { matchCommands, type Command } from './SearchDialog';

const noop = () => {};
const list: Command[] = [
  { id: 'new-task', label: 'New task', icon: 'plus', run: noop },
  { id: 'go-tasks', label: 'Go to Tasks', icon: 'list', keywords: 'view open show', run: noop },
  { id: 'export', label: 'Export tasks as CSV', icon: 'download', keywords: 'spreadsheet excel download', run: noop },
  { id: 'theme-dark', label: 'Dark theme', icon: 'theme', keywords: 'appearance colour night', run: noop },
];

describe('the command bar', () => {
  it('lists every command for an empty query', () => {
    expect(matchCommands(list, '  ')).toHaveLength(list.length);
  });

  it('finds commands by label or keywords, needing every word', () => {
    expect(matchCommands(list, 'excel').map((c) => c.id)).toEqual(['export']);
    expect(matchCommands(list, 'NIGHT').map((c) => c.id)).toEqual(['theme-dark']);
    expect(matchCommands(list, 'task csv').map((c) => c.id)).toEqual(['export']);
    expect(matchCommands(list, 'zebra')).toEqual([]);
  });

  it('puts a label that starts with the words first', () => {
    expect(matchCommands(list, 'task').map((c) => c.id)).toEqual(['new-task', 'go-tasks', 'export']);
    expect(matchCommands(list, 'go').map((c) => c.id)[0]).toBe('go-tasks');
  });
});
