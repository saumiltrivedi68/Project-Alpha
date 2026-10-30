import { describe, expect, it } from 'vitest';
import { demoChat } from './demoChat';
import { demoSnapshot } from './demo';
import { fold, PER_KIND, searchSpace } from './search';
import type { SpaceSnapshot } from './snapshot';

const s = demoSnapshot('2026-10-30');
const as = (id: string): SpaceSnapshot => ({ ...s, me: s.members.find((m) => m.id === id)! });
const titles = (hits: { title: string }[]) => hits.map((h) => h.title);

describe('search', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(fold('  Café   ŌPEN ')).toBe('cafe open');
    expect(titles(searchSpace(s, null, 'BARRICADES').task)).toContain('Barricades for OAT front row');
    expect(titles(searchSpace(s, null, 'kavi   sammelan').team)).toEqual(['Kavi Sammelan & Mushaira']);
  });

  it('needs every word, in any order, and puts title matches first', () => {
    expect(titles(searchSpace(s, null, 'row front').task)).toEqual(['Barricades for OAT front row']);
    // Open tasks with "vendor" in the title, then the open task whose blocked reason mentions a vendor,
    // then finished ones; the list stops at eight.
    const vendor = searchSpace(s, null, 'vendor').task;
    expect(vendor).toHaveLength(PER_KIND);
    const firstDone = vendor.findIndex((h) => h.kind === 'task' && h.task.status === 'done');
    expect(vendor[firstDone - 1].title).toBe('Barricades for OAT front row');
    expect(vendor.slice(0, firstDone - 1).every((h) => /vendor/i.test(h.title))).toBe(true);
    expect(vendor.slice(firstDone).every((h) => h.kind === 'task' && h.task.status === 'done')).toBe(true);
    // A finished task comes after an open one, even when the finished one matches in its title.
    expect(titles(searchSpace(s, null, 'dean').task)).toEqual(['Get co-sponsor MoU signed', 'Get budget signed by the Dean']);
  });

  it('finds people by name or team', () => {
    expect(titles(searchSpace(s, null, 'stage').person)).toEqual(expect.arrayContaining(['Dhruv Saxena', 'Pooja Verma', 'Kabir Malik']));
    expect(searchSpace(s, null, 'kabir').person[0].detail).toBe('Member · Stage & sound');
  });

  it('searches only what the person can read', () => {
    const pooja = as('pooja');
    expect(titles(searchSpace(pooja, null, 'sponsor').task)).toEqual([]);
    expect(titles(searchSpace(pooja, null, 'title sponsorship').team)).toEqual([]);
    expect(titles(searchSpace(s, null, 'sponsor').task).length).toBeGreaterThan(0);
  });

  it('searches group messages only in the person’s own groups', () => {
    const dhruv = as('dhruv');
    const chat = demoChat(dhruv);
    const mine = searchSpace(dhruv, chat, 'generator').message;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine[0].detail).toMatch(/ in /);
    const ishaan = as('ishaan');
    expect(searchSpace(ishaan, demoChat(ishaan), 'generator').message).toEqual([]);
  });

  it('waits for two letters and caps each kind', () => {
    expect(searchSpace(s, null, 'a').task).toEqual([]);
    expect(searchSpace(s, null, 'e').person).toEqual([]);
    expect(searchSpace(s, null, 'an').person.length).toBeLessThanOrEqual(PER_KIND);
  });
});
