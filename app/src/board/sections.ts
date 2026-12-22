import { bounds, edgeEnds, edgePath, type Point } from "./geometry.ts";
import { yarnExtent } from "./yarn.ts";
import type { Board, BoardNode, Edit } from "./model.ts";

type Bounds = Point & Pick<BoardNode, "width" | "height">;

function contains(outer: Bounds, inner: Bounds) {
  return outer.x <= inner.x && outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;
}

// Files can list children before parents. Resolve each validated chain once, without recursion.
export function sectionDepths(nodes: BoardNode[]) {
  const sections = new Map<string, BoardNode>();
  for (const node of nodes) if (node.type === "section") sections.set(node.id, node);
  const depths = new Map<string, number>();
  for (const section of sections.values()) {
    let current: BoardNode | undefined = section;
    const path: string[] = [];
    while (current && !depths.has(current.id)) {
      path.push(current.id);
      current = current.parentId ? sections.get(current.parentId) : undefined;
    }
    let depth = current ? depths.get(current.id)! : -1;
    while (path.length) depths.set(path.pop()!, ++depth);
  }
  return depths;
}

export function subtree(board: Pick<Board, "nodes">, root: string) {
  return withDescendants(board.nodes, [root]);
}

function withDescendants(nodes: BoardNode[], roots: Iterable<string>) {
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const group = children.get(node.parentId);
    if (group) group.push(node.id);
    else children.set(node.parentId, [node.id]);
  }
  const ids = new Set(roots);
  for (const id of ids) children.get(id)?.forEach(child => ids.add(child));
  return ids;
}

// A shared boundary counts. An image frame doesn't, so toggling it never changes ownership. At equal depth the last painted sibling wins.
function parentFor(nodes: BoardNode[], node: BoardNode, exclude?: Set<string>, depths = sectionDepths(nodes)) {
  let parent: string | undefined;
  let best = -1;
  for (const candidate of nodes) {
    if (candidate.type !== "section" || exclude?.has(candidate.id) || !contains(candidate, node)) continue;
    const depth = depths.get(candidate.id)!;
    if (depth >= best) {
      parent = candidate.id;
      best = depth;
    }
  }
  return parent;
}

function enclose(board: Board, section: BoardNode, edits: Edit[]) {
  for (const node of board.nodes) {
    if (node.id !== section.id && node.parentId === section.parentId && contains(section, node)) {
      edits.push({ type: "updateNode", id: node.id, patch: { parentId: section.id } });
    }
  }
}

export function placementEdits(board: Board, node: BoardNode): Edit[] {
  const placed = { ...node, parentId: parentFor(board.nodes, node) };
  const edits: Edit[] = [{ type: "create", node: placed }];
  if (placed.type === "section") enclose(board, placed, edits);
  return edits;
}

export function resizeEdits(board: Board, node: BoardNode, size: Pick<Bounds, "width" | "height"> & Partial<Point>): Edit[] {
  const next = { ...node, ...size };
  const parentId = parentFor(board.nodes, next, subtree(board, node.id));
  const edits: Edit[] = [{ type: "updateNode", id: node.id, patch: { ...size, parentId } }];
  if (node.type === "section") {
    for (const child of board.nodes) {
      if (child.parentId === node.id && !contains(next, child)) {
        edits.push({ type: "updateNode", id: child.id, patch: { parentId: node.parentId } });
      }
    }
    // When growing past an ancestor, don't adopt that ancestor as a child.
    if (parentId === node.parentId) enclose(board, next, edits);
  }
  return edits;
}

export function movingNodes(board: Board, selection: ReadonlySet<string>) {
  return withDescendants(board.nodes, board.nodes.filter(node => selection.has(node.id)).map(node => node.id));
}

// Only moving roots change ownership. Exclude the whole moving set from drop targets.
export function moveEdits(board: Board, ids: Set<string>, delta: Point): Edit[] {
  const edits: Edit[] = [];
  const depths = sectionDepths(board.nodes);
  const parents = board.nodes.filter(node => node.type === "section" && !ids.has(node.id));
  for (const node of board.nodes) {
    if (!ids.has(node.id)) continue;
    const x = node.x + delta.x, y = node.y + delta.y;
    edits.push({ type: "move", id: node.id, x, y });
    if (!node.parentId || !ids.has(node.parentId)) {
      const parentId = parentFor(parents, { ...node, x, y }, undefined, depths);
      if (parentId !== node.parentId) edits.push({ type: "updateNode", id: node.id, patch: { parentId } });
    }
  }
  return edits;
}

// World geometry, including outlying legacy children and external bends of internal paths.
export function sectionBounds(board: Board, id?: string, ids = id === undefined ? undefined : subtree(board, id)): Bounds {
  const nodes = new Map<string, BoardNode>();
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  function include(point: Point) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  for (const node of board.nodes) {
    if (ids && !ids.has(node.id)) continue;
    nodes.set(node.id, node);
    const box = bounds(node);
    include(box);
    include({ x: box.x + box.width, y: box.y + box.height });
  }
  if (id !== undefined && nodes.get(id)?.type !== "section") throw new Error(`Unknown section ${id}`);
  if (!nodes.size) throw new Error("The board is empty.");
  for (const edge of board.edges) {
    const a = nodes.get(edge.from), b = nodes.get(edge.to);
    if (!a || !b) continue;
    const ends = edgeEnds(edge, a, b);
    if (edge.route === "yarn") yarnExtent(...ends).forEach(include);
    else include(edgePath(edge, ...ends));
  }
  return { x, y, width: right - x, height: bottom - y };
}
