import { describe, expect, it } from 'vitest';
import { inviteCodeFrom, safeNext } from './safeNext';

describe('safeNext', () => {
  it('keeps same-site paths', () => {
    expect(safeNext('/spaces/abc')).toBe('/spaces/abc');
    expect(safeNext('/join/xyz?a=1')).toBe('/join/xyz?a=1');
  });
  it('falls back for anything that could leave the site', () => {
    expect(safeNext('https://evil.example')).toBe('/spaces');
    expect(safeNext('//evil.example')).toBe('/spaces');
    expect(safeNext('/\\evil.example')).toBe('/spaces');
    expect(safeNext('javascript:alert(1)')).toBe('/spaces');
    expect(safeNext('/ok\nSet-Cookie: x=1')).toBe('/spaces');
  });
  it('falls back when nothing is given', () => {
    expect(safeNext(null)).toBe('/spaces');
    expect(safeNext('')).toBe('/spaces');
    expect(safeNext(undefined, '/x')).toBe('/x');
  });
});

describe('inviteCodeFrom', () => {
  it('takes the code from a pasted link or a bare code', () => {
    expect(inviteCodeFrom('https://sangam.example/join/abc123DEF')).toBe('abc123DEF');
    expect(inviteCodeFrom('  abc123DEF  ')).toBe('abc123DEF');
    expect(inviteCodeFrom('https://sangam.example/join/abc123DEF/')).toBe('abc123DEF');
    expect(inviteCodeFrom('https://sangam.example/join/abc123DEF?utm=1')).toBe('abc123DEF');
  });
  it('strips characters that cannot be in a code', () => {
    expect(inviteCodeFrom("abc'; drop table")).toBe('abcdroptable');
    expect(inviteCodeFrom('https://sangam.example/join/abc123#frag')).toBe('abc123');
    expect(inviteCodeFrom('')).toBe('');
  });
});
