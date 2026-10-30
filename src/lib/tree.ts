import type { TreeNode } from './types';

const bySort = (a: TreeNode, b: TreeNode) => a.sort - b.sort || a.name.localeCompare(b.name);

/**
 * Indexes a list of nodes. A node whose parent is missing from the list (for
 * example because the viewer cannot see it) is treated as a top-level node.
 */
export function indexTree(nodes: TreeNode[]): {
  roots: TreeNode[];
  children: Map<string, TreeNode[]>;
} {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string, TreeNode[]>();
  const roots: TreeNode[] = [];
  for (const n of nodes) {
    if (n.parentId && ids.has(n.parentId)) {
      const list = children.get(n.parentId) ?? [];
      list.push(n);
      children.set(n.parentId, list);
    } else {
      roots.push(n);
    }
  }
  roots.sort(bySort);
  for (const list of children.values()) list.sort(bySort);
  return { roots, children };
}

/** Everything below `rootId` in reading order. `depth` 1 is a direct child. */
export function flattenBranch(
  nodes: TreeNode[],
  rootId: string,
): { node: TreeNode; depth: number }[] {
  const { children } = indexTree(nodes);
  const out: { node: TreeNode; depth: number }[] = [];
  const seen = new Set<string>([rootId]);
  const walk = (id: string, depth: number) => {
    for (const child of children.get(id) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push({ node: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(rootId, 1);
  return out;
}

export function descendantIds(nodes: TreeNode[], id: string): string[] {
  return flattenBranch(nodes, id).map((x) => x.node.id);
}

/** The chain from the top-level node down to `id`. */
export function pathTo(nodes: TreeNode[], id: string): TreeNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const path: TreeNode[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    path.unshift(current);
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}
