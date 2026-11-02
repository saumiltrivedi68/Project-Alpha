import { flattenBranch, indexTree } from './tree';
import type { TreeNode } from './types';

/** Fixed measurements, in pixels, for the laptop tree map. */
export const L = {
  /** Half a gutter, so the outermost arrows stay on the canvas. */
  margin: 10,
  /** Column pitch: one team box plus the gutter after it. */
  colW: 180,
  gutter: 20,
  teamH: 124,
  /** Where the sub-teams start, measured in from the column's left edge. */
  kidInset: 14,
  indent: 12,
  kidH: 60,
  kidPitch: 66,
  kidTop: 14,
  /** First "waits on" lane, below the deepest column. */
  laneTop: 28,
  lanePitch: 26,
  bottomPad: 16,
} as const;

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'team' | 'child';
  /** 1 for a team, 2 and up for what is below. */
  depth: number;
  /** Column index. */
  col: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TreeLayout {
  width: number;
  height: number;
  boxes: Box[];
  byId: Map<string, Box>;
  /** Spine and ticks joining each team to what is below it. */
  segments: Segment[];
  /** y of each "waits on" lane, top to bottom. */
  lanes: number[];
}

const teamW = L.colW - L.gutter;

/** Left edge of a column. */
export function columnX(col: number): number {
  return L.margin + col * L.colW;
}

/**
 * Lays the tree out as one column per top-level team. Everything below a team
 * is stacked under it in reading order, indented by depth and joined to a
 * spine. Below the columns sits one lane per dependency for its arrow.
 */
export function layoutTree(nodes: TreeNode[], laneCount = 0): TreeLayout {
  const { roots } = indexTree(nodes);
  const boxes: Box[] = [];
  const segments: Segment[] = [];
  let bottom = 0;

  roots.forEach((team, col) => {
    const x = columnX(col);
    boxes.push({ id: team.id, x, y: 0, w: teamW, h: L.teamH, kind: 'team', depth: 1, col });
    bottom = Math.max(bottom, L.teamH);

    const spineX = x + L.kidInset / 2;
    let lastTick: number | null = null;
    flattenBranch(nodes, team.id).forEach(({ node, depth }, row) => {
      const indent = (depth - 1) * L.indent;
      const kx = x + L.kidInset + indent;
      const ky = L.teamH + L.kidTop + row * L.kidPitch;
      boxes.push({ id: node.id, x: kx, y: ky, w: teamW - L.kidInset - indent, h: L.kidH, kind: 'child', depth: depth + 1, col });
      const cy = ky + L.kidH / 2;
      segments.push({ x1: spineX, y1: cy, x2: kx, y2: cy });
      lastTick = cy;
      bottom = Math.max(bottom, ky + L.kidH);
    });
    if (lastTick !== null) {
      segments.push({ x1: spineX, y1: L.teamH, x2: spineX, y2: lastTick });
    }
  });

  const lanes = Array.from({ length: laneCount }, (_, i) => bottom + L.laneTop + i * L.lanePitch);
  const width = L.margin * 2 + Math.max(roots.length, 1) * L.colW - L.gutter;
  const height = (lanes.length ? lanes[lanes.length - 1] + L.lanePitch : bottom) + L.bottomPad;
  return { width, height, boxes, byId: new Map(boxes.map((b) => [b.id, b])), segments, lanes };
}

/**
 * SVG path for a "waits on" arrow, from the node being waited on to the node
 * that waits. It leaves the blocker's right edge into the gutter beside its
 * column, drops to its own lane under the tree, crosses, climbs the gutter to
 * the left of the waiting node's column and ends on its left edge. Gutters
 * and lanes hold no boxes, so the arrow never crosses one.
 */
export function routeDependency(blocker: Box, waiter: Box, laneY: number): string {
  const by = blocker.y + blocker.h - 14;
  const wy = waiter.y + waiter.h - 14;
  const outX = columnX(blocker.col) + teamW + L.gutter / 2;
  const inX = columnX(waiter.col) - L.gutter / 2;
  return `M ${blocker.x + blocker.w} ${by} H ${outX} V ${laneY} H ${inX} V ${wy} H ${waiter.x}`;
}
