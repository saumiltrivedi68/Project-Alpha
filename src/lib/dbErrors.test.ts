import { describe, expect, it } from 'vitest';
import { friendlyError, NOT_ALLOWED } from './dbErrors';

describe('friendlyError', () => {
  it('passes on the messages from Sangam’s own rules', () => {
    expect(friendlyError('a space needs at least one coordinator')).toBe('A space needs at least one coordinator.');
    expect(friendlyError('ERROR: only someone above this team can change who heads it')).toBe(
      'Only someone above this team can change who heads it.',
    );
  });

  it('explains permission and constraint failures in plain words', () => {
    expect(friendlyError('new row violates row-level security policy for table "nodes"')).toBe(NOT_ALLOWED);
    expect(friendlyError('new row for relation "tasks" violates check constraint "tasks_blocked_needs_reason"')).toMatch(/waiting on/);
    expect(friendlyError('duplicate key value violates unique constraint "node_dependencies_node_id_waits_on_node_id_key"')).toMatch(/already waits/);
  });

  it('never shows raw database text it does not recognise', () => {
    expect(friendlyError('relation "secret_table" does not exist')).toBe('That was not saved. Please try again.');
    expect(friendlyError(null)).toBe('That was not saved. Please try again.');
  });
});
