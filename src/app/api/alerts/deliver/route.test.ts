import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

describe('POST /api/alerts/deliver', () => {
  afterEach(() => vi.unstubAllEnvs());
  const call = (auth?: string) =>
    POST(new NextRequest('http://localhost/api/alerts/deliver', { method: 'POST', headers: auth ? { authorization: auth } : {} }));

  it('refuses calls without the shared secret', async () => {
    vi.stubEnv('ALERTS_SECRET', 'x'.repeat(40));
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    expect((await call(`Bearer ${'y'.repeat(40)}`)).status).toBe(401);
  });

  it('refuses everything when the secret is missing or too short', async () => {
    vi.stubEnv('ALERTS_SECRET', 'short');
    expect((await call('Bearer short')).status).toBe(401);
  });

  it('lets the right secret through to the next check', async () => {
    vi.stubEnv('ALERTS_SECRET', 'x'.repeat(40));
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const res = await call(`Bearer ${'x'.repeat(40)}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Supabase service key is not set' });
  });
});
