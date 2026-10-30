import { describe, expect, it } from 'vitest';
import { decodePayload, encodePayload } from './payload';

describe('message payloads', () => {
  it('round-trips text and a file', () => {
    const p = { text: 'Rider attached', file: { path: 'dm/s/a/b/x', name: 'rider.pdf', size: 1200, mime: 'application/pdf', key: 'k', nonce: 'n' } };
    expect(decodePayload(encodePayload(p))).toEqual(p);
    expect(decodePayload(encodePayload({ text: 'hi', file: null }))).toEqual({ text: 'hi', file: null });
  });

  it('refuses anything malformed, empty, oversized or from another version', () => {
    expect(decodePayload('not json')).toBeNull();
    expect(decodePayload(JSON.stringify({ v: 2, text: 'hi' }))).toBeNull();
    expect(decodePayload(JSON.stringify({ v: 1, text: '' }))).toBeNull();
    expect(decodePayload(JSON.stringify({ v: 1, text: 'x'.repeat(4001) }))).toBeNull();
    expect(decodePayload(JSON.stringify({ v: 1, text: 'hi', file: { path: 'p', name: 'n', size: 11 * 1024 * 1024, mime: 'm', key: 'k', nonce: 'n' } }))).toBeNull();
    expect(decodePayload(JSON.stringify({ v: 1, text: 'hi', file: { path: 7 } }))).toBeNull();
  });
});
