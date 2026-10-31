import { describe, expect, it } from 'vitest';
import { columnX, L, layoutTree, routeDependency } from './layout';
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

  it('sizes the canvas to the number of teams', () => {
    expect(layout.width).toBe(10 + 5 * 180 - 20 + 10);
    expect(columnX(0)).toBe(10);
    expect(columnX(3)).toBe(550);
  });

  it('puts one team per column, along the top', () => {
    const team = (id: string) => layout.byId.get(id)!;
    expect(team('t0')).toMatchObject({ x: 10, y: 0, w: 160, h: 124, kind: 'team', col: 0 });
    expect(team('t1').x).toBe(190);
    expect(team('t4').x).toBe(730);
  });

  it('stacks what is below a team under it', () => {
    const kid = (id: string) => layout.byId.get(id)!;
    expect(kid('t0k0')).toMatchObject({ x: 24, y: 138, w: 146, h: 60, kind: 'child', col: 0 });
    expect(kid('t0k1').y).toBe(204);
    expect(kid('t0k3').y).toBe(336);
  });

  it('is tall enough for the longest column', () => {
    expect(layout.height).toBe(336 + 60 + 16);
    expect(layout.lanes).toEqual([]);
  });

  it('adds one lane per dependency below the deepest column', () => {
    const withLanes = layoutTree(nodes, 2);
    expect(withLanes.lanes).toEqual([424, 450]);
    expect(withLanes.height).toBe(450 + 26 + 16);
  });

  it('indents deeper levels', () => {
    const deep = layoutTree([n('t', null), n('a', 't'), n('a1', 'a')]);
    const a = deep.byId.get('a')!;
    const a1 = deep.byId.get('a1')!;
    expect(a1.x).toBe(a.x + 12);
    expect(a1.w).toBe(a.w - 12);
    expect(a1.depth).toBe(3);
  });

  it('copes with an empty tree', () => {
    const empty = layoutTree([]);
    expect(empty.boxes).toHaveLength(0);
    expect(empty.width).toBeGreaterThan(0);
  });
});

describe('routeDependency', () => {
  const layout = layoutTree(nodes, 1);
  const box = (id: string) => layout.byId.get(id)!;
  const lane = layout.lanes[0];

  it('runs through the gutters and the lane, not across other columns', () => {
    // From column 1 back to column 0: out of the right gutter of column 1, down,
    // across under the tree, up the left gutter of column 0, into the box.
    expect(routeDependency(box('t1k0'), box('t0k0'), lane)).toBe('M 350 184 H 360 V 424 H 0 V 184 H 24');
  });

  it('goes the long way round within one column', () => {
    expect(routeDependency(box('t0k0'), box('t0k2'), lane)).toBe('M 170 184 H 180 V 424 H 0 V 316 H 24');
  });

  it('never has a horizontal run above the lanes wider than a gutter', () => {
    const d = routeDependency(box('t0k1'), box('t4k3'), lane);
    const [, , , , outX, , , , inX] = d.split(' ');
    expect(Number(outX) - (box('t0k1').x + box('t0k1').w)).toBeLessThanOrEqual(16);
    expect(box('t4k3').x - Number(inX)).toBeLessThanOrEqual(L.kidInset + L.gutter);
  });
});
