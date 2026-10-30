import { flattenBranch, indexTree } from './tree';
import type { TreeNode } from './types';

/** Fixed measurements, in pixels, for the laptop tree map. */
export const L = {
  margin: 24,
  colW: 168,
  teamOffset: 8,
  teamW: 152,
  teamH: 88,
  kidW: 128,
  kidH: 56,
  kidPitch: 68,
  kidTop: 24,
  indent: 16,
  rootW: 220,
  rootH: 64,
  rootTop: 28,
  stem: 28,
  busToTeam: 28,
  bottomPad: 12,
} as const;

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'root' | 'team' | 'child';
  /** 0 for the event, 1 for a team, 2 and up for what is below. */
  depth: number;
  /** Column index, -1 for the event node. */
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
  root: Box;
  boxes: Box[];
  byId: Map<string, Box>;
  segments: Segment[];
}

export const ROOT_ID = '__root__';

/**
 * Lays the tree out as one column per top-level team. Everything below a team
 * is stacked under it in reading order, indented by depth, joined to a spine.
 */
export function layoutTree(nodes: TreeNode[]): TreeLayout {
  const { roots } = indexTree(nodes);
  const count = Math.max(roots.length, 1);
  const width = Math.max(L.margin * 2 + count * L.colW, L.rootW + L.margin * 2);

  const root: Box = {
    id: ROOT_ID,
    x: Math.round((width - L.rootW) / 2),
    y: L.rootTop,
    w: L.rootW,
    h: L.rootH,
    kind: 'root',
    depth: 0,
    col: -1,
  };
  const busY = L.rootTop + L.rootH + L.stem;
  const teamY = busY + L.busToTeam;

  const boxes: Box[] = [];
  const segments: Segment[] = [];
  const rootCx = root.x + root.w / 2;
  segments.push({ x1: rootCx, y1: root.y + root.h, x2: rootCx, y2: busY });

  let bottom = root.y + root.h;
  const centres: number[] = [];

  roots.forEach((team, col) => {
    const x = L.margin + L.teamOffset + col * L.colW;
    boxes.push({ id: team.id, x, y: teamY, w: L.teamW, h: L.teamH, kind: 'team', depth: 1, col });
    const cx = x + L.teamW / 2;
    centres.push(cx);
    segments.push({ x1: cx, y1: busY, x2: cx, y2: teamY });
    bottom = Math.max(bottom, teamY + L.teamH);

    const spineX = x + 10;
    let lastTick: number | null = null;
    flattenBranch(nodes, team.id).forEach(({ node, depth }, row) => {
      const indent = (depth - 1) * L.indent;
      const kx = x + 24 + indent;
      const kw = Math.max(L.kidW - indent, 96);
      const ky = teamY + L.teamH + L.kidTop + row * L.kidPitch;
      boxes.push({ id: node.id, x: kx, y: ky, w: kw, h: L.kidH, kind: 'child', depth: depth + 1, col });
      const cy = ky + L.kidH / 2;
      segments.push({ x1: spineX, y1: cy, x2: kx, y2: cy });
      lastTick = cy;
      bottom = Math.max(bottom, ky + L.kidH);
    });
    if (lastTick !== null) {
      segments.push({ x1: spineX, y1: teamY + L.teamH, x2: spineX, y2: lastTick });
    }
  });

  if (centres.length > 1) {
    segments.push({ x1: centres[0], y1: busY, x2: centres[centres.length - 1], y2: busY });
  }

  const all = [root, ...boxes];
  return {
    width,
    height: bottom + L.bottomPad,
    root,
    boxes,
    byId: new Map(all.map((b) => [b.id, b])),
    segments,
  };
}

/**
 * SVG path for a "waits on" arrow, drawn from the node being waited on to the
 * node that waits. It runs through the gutter beside the waiting node and
 * ends on its edge, so an arrowhead marker points at the one that is stuck.
 */
export function routeDependency(blocker: Box, waiter: Box): string {
  const by = blocker.y + blocker.h - 12;
  const wy = waiter.y + waiter.h - 12;
  if (blocker.col === waiter.col) {
    const sx = blocker.x + blocker.w;
    const ex = waiter.x + waiter.w;
    const gx = Math.max(sx, ex) + 14;
    return `M ${sx} ${by} H ${gx} V ${wy} H ${ex}`;
  }
  if (blocker.col < waiter.col) {
    const sx = blocker.x + blocker.w;
    const gx = waiter.x - 20;
    return `M ${sx} ${by} H ${gx} V ${wy} H ${waiter.x}`;
  }
  const sx = blocker.x;
  const ex = waiter.x + waiter.w;
  const gx = ex + 20;
  return `M ${sx} ${by} H ${gx} V ${wy} H ${ex}`;
}
