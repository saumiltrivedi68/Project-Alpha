import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { loadSnapshot } from './loadSnapshot';

type Result = { data: unknown; error: { message: string } | null };

/** A stand-in for the Supabase client: each table returns what the test says, and the filters are recorded. */
function stubClient(tables: Record<string, Result>, calls: string[] = []): SupabaseClient {
  const builder = (table: string) => {
    const result = tables[table] ?? { data: [], error: null };
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (column: string, value: string) => {
        calls.push(`${table}.${column}=${value}`);
        return chain;
      },
      in: (column: string) => {
        calls.push(`${table}.${column} in`);
        return chain;
      },
      maybeSingle: () => Promise.resolve(result),
      then: (resolve: (r: Result) => unknown) => resolve(result),
    };
    return chain;
  };
  return { from: builder } as unknown as SupabaseClient;
}

const space = {
  id: 's1', name: 'Fest', event_date: null, tree_visibility: 'heads',
  members_can_self_create: true, invite_code: 'code',
};
const member = { id: 'm1', space_id: 's1', user_id: 'u1', role: 'coordinator', parent_member_id: null, node_id: null };

describe('loadSnapshot', () => {
  it('returns a snapshot for a member and asks only for that space', async () => {
    const calls: string[] = [];
    const client = stubClient(
      {
        spaces: { data: space, error: null },
        members: { data: [member], error: null },
        profiles: { data: [{ id: 'u1', display_name: 'Asha' }], error: null },
      },
      calls,
    );
    const snap = await loadSnapshot(client, 's1', 'u1', '2026-10-30');
    expect(snap?.me.name).toBe('Asha');
    expect(snap?.space.name).toBe('Fest');
    expect(calls).toContain('spaces.id=s1');
    expect(calls).toContain('tasks.space_id=s1');
    expect(calls).toContain('profiles.id in');
  });

  it('returns null when the space cannot be seen', async () => {
    const client = stubClient({ spaces: { data: null, error: null } });
    expect(await loadSnapshot(client, 's1', 'u1', '2026-10-30')).toBeNull();
  });

  it('returns null when the person is not a member', async () => {
    const client = stubClient({
      spaces: { data: space, error: null },
      members: { data: [member], error: null },
    });
    expect(await loadSnapshot(client, 's1', 'someone-else', '2026-10-30')).toBeNull();
  });

  it('raises database errors instead of showing an empty space', async () => {
    const client = stubClient({
      spaces: { data: space, error: null },
      tasks: { data: null, error: { message: 'permission denied' } },
    });
    await expect(loadSnapshot(client, 's1', 'u1', '2026-10-30')).rejects.toThrow('permission denied');
  });
});
