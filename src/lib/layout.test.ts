import { describe, expect, it } from 'vitest';
import { layoutTree, ROOT_ID, routeDependency } from './layout';
import { descendantIds, flattenBranch, indexTree, pathTo } from './tree';
import type { TreeNode } from './types';

const n = (id: string, parentId: string | null, sort = 0): TreeNode => ({
  id,
  spaceId: 's',
  parentId,
  name: id,
  headMemberId: null,
  sort,
});

// Five teams, as in the design mock: 4, 3, 4, 3 and 4 items below them.
const sizes = [4, 3, 4, 3, 4];
const nodes: TreeNode[] = sizes.flatMap((count, i) => [
  n(`t${i}`, null, i),
  ...Array.from({ length: count }, (_, j) => n(`t${i}k${j}`, `t${i}`, j)),
]);

describe('tree helpers', () => {
  it('treats nodes with a missing parent as top-level', () => {
    const { roots } = indexTree([n('a', 'hidden'), n('b', null)]);
    expect(roots.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('flattens a branch in reading order with depths', () => {
    const tree = [n('t', null), n('a', 't', 0), n('a1', 'a', 0), n('b', 't', 1)];
    expect(flattenBranch(tree, 't').map((x) => [x.node.id, x.depth])).toEqual([
      ['a', 1],
      ['a1', 2],
      ['b', 1],
    ]);
    expect(descendantIds(tree, 'a')).toEqual(['a1']);
  });

  it('builds the path from the top down', () => {
    const tree = [n('t', null), n('a', 't'), n('a1', 'a')];
    expect(pathTo(tree, 'a1').map((x) => x.id)).toEqual(['t', 'a', 'a1']);
  });

  it('does not loop on a corrupted cycle', () => {
    const loop = [n('x', 'y'), n('y', 'x')];
    expect(pathTo(loop, 'x').length).toBeLessThanOrEqual(2);
  });
});

describe('layoutTree', () => {
  const layout = layoutTree(nodes);

  it('sizes the canvas to the number of teams and centres the event node', () => {
    expect(layout.width).toBe(888);
    expect(layout.root).toMatchObject({ x: 334, y: 28, w: 220, h: 64 });
  });

  it('puts one team per column', () => {
    const team = (id: string) => layout.byId.get(id)!;
    expect(team('t0')).toMatchObject({ x: 32, y: 148, kind: 'team', col: 0 });
    expect(team('t1').x).toBe(200);
    expect(team('t4').x).toBe(704);
  });

  it('stacks what is below a team under it', () => {
    const kid = (id: string) => layout.byId.get(id)!;
    expect(kid('t0k0')).toMatchObject({ x: 56, y: 260, w: 128, h: 56, kind: 'child', col: 0 });
    expect(kid('t0k1').y).toBe(328);
    expect(kid('t0k3').y).toBe(464);
  });

  it('is tall enough for the longest column', () => {
    expect(layout.height).toBe(464 + 56 + 12);
  });

  it('indents deeper levels', () => {
    const deep = layoutTree([n('t', null), n('a', 't'), n('a1', 'a')]);
    const a = deep.byId.get('a')!;
    const a1 = deep.byId.get('a1')!;
    expect(a1.x).toBe(a.x + 16);
    expect(a1.w).toBe(a.w - 16);
    expect(a1.depth).toBe(3);
  });

  it('copes with an empty tree', () => {
    const empty = layoutTree([]);
    expect(empty.boxes).toHaveLength(0);
    expect(empty.byId.get(ROOT_ID)).toBeDefined();
    expect(empty.width).toBeGreaterThan(0);
  });
});

describe('routeDependency', () => {
  const layout = layoutTree(nodes);
  const box = (id: string) => layout.byId.get(id)!;

  it('draws a straight arrow between neighbouring columns on the same row', () => {
    expect(routeDependency(box('t1k0'), box('t0k0'))).toBe('M 224 304 H 204 V 304 H 184');
    expect(routeDependency(box('t0k1'), box('t1k1'))).toBe('M 184 372 H 204 V 372 H 224');
  });

  it('steps through the gutter when the rows differ', () => {
    expect(routeDependency(box('t1k1'), box('t2k1'))).toBe('M 352 372 H 372 V 372 H 392');
    expect(routeDependency(box('t1k0'), box('t2k1'))).toBe('M 352 304 H 372 V 372 H 392');
  });

  it('routes within one column down the right-hand side', () => {
    expect(routeDependency(box('t0k0'), box('t0k2'))).toBe('M 184 304 H 198 V 440 H 184');
  });
});
