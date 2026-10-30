import { describe, expect, it } from 'vitest';
import { demoSnapshot } from './demo';
import type { SpaceSnapshot } from './snapshot';
import { applyTemplate, teamCount, TEMPLATES, templateBlocker } from './templates';

const full = demoSnapshot('2026-10-30');
const empty: SpaceSnapshot = { ...full, nodes: [], tasks: [], deps: [], checklist: [], requests: [] };
const as = (s: SpaceSnapshot, id: string): SpaceSnapshot => ({ ...s, me: s.members.find((m) => m.id === id)! });

describe('templates', () => {
  it('builds the fest tree in order, sub-teams under their team', () => {
    const r = applyTemplate(empty, 'fest');
    if (!r.ok) throw new Error(r.error);
    expect(r.snapshot.nodes).toHaveLength(teamCount(TEMPLATES.fest));
    const tops = r.snapshot.nodes.filter((n) => !n.parentId);
    expect(tops.map((n) => n.name)).toEqual(TEMPLATES.fest.teams.map((t) => t.name));
    const show = tops.find((n) => n.name === 'Show Management')!;
    expect(r.snapshot.nodes.filter((n) => n.parentId === show.id).map((n) => n.name)).toEqual(['Pronites', 'Stage & sound', 'Artist relations']);
    expect(r.snapshot.nodes.every((n) => n.headMemberId === null)).toBe(true);
  });

  it('builds the small group project tree', () => {
    const r = applyTemplate(empty, 'project');
    expect(r.ok && r.snapshot.nodes.map((n) => n.name)).toEqual(['Research', 'Writing', 'Slides & visuals', 'Presentation', 'Submission & deadlines']);
  });

  it('is only for the coordinator, and only in an empty space', () => {
    expect(templateBlocker(empty)).toBeNull();
    expect(templateBlocker(as(empty, 'tanvi'))).toMatch(/Only the coordinator/);
    expect(applyTemplate(as(empty, 'tanvi'), 'fest')).toMatchObject({ ok: false });
    expect(templateBlocker(full)).toMatch(/no teams yet/);
    expect(applyTemplate(full, 'project')).toMatchObject({ ok: false });
  });
});
