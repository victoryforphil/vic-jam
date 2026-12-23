import { bounds, edgeEnds, edgePath, type Point } from "./geometry.ts";
import { yarnExtent } from "./yarn.ts";
import type { Board, BoardNode, EdgePosition, Edit } from "./model.ts";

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

// Caller has already given visible objects and canvas controls first chance at the pointer.
export function sectionAt(nodes: BoardNode[], depths: Map<string, number>, at: Point, zoom: number) {
  let border: string | undefined, interior: string | undefined;
  let nearest = 7 / zoom, borderDepth = -1, interiorDepth = -1;
  for (const node of nodes) {
    if (node.type !== "section") continue;
    const depth = depths.get(node.id)!;
    const halfWidth = node.width / 2, halfHeight = node.height / 2;
    const radius = Math.min(8, halfWidth, halfHeight);
    const x = Math.abs(at.x - node.x - halfWidth) - halfWidth + radius;
    const y = Math.abs(at.y - node.y - halfHeight) - halfHeight + radius;
    // Signed distance to the same rounded rectangle as the frame outline.
    const distance = Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - radius;
    const gap = Math.abs(distance);
    if (gap < nearest || (gap === nearest && depth >= borderDepth)) {
      border = node.id;
      nearest = gap;
      borderDepth = depth;
    }
    if (distance <= 0 && depth >= interiorDepth) {
      interior = node.id;
      interiorDepth = depth;
    }
  }
  return border ?? interior;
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
function parentFor(nodes: BoardNode[], node: Bounds, exclude?: Set<string>, depths = sectionDepths(nodes)) {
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

/** The section a dropped box would belong to. */
export function sectionHolding(nodes: BoardNode[], box: Bounds) {
  return parentFor(nodes, box);
}

function enclose(board: Board, section: BoardNode, edits: Edit[]) {
  for (const node of board.nodes) {
    if (node.id !== section.id && node.parentId === section.parentId && contains(section, node)) {
      edits.push({ type: "updateNode", id: node.id, patch: { parentId: section.id } });
    }
  }
}

/** A movable label keeps its shape's section, whatever a new or resized frame happens to cover. */
function keepLabels(board: Board, edits: Edit[]): Edit[] {
  const owners = new Map<string, string | undefined>();
  for (const edit of edits) {
    if (edit.type === "updateNode" && "parentId" in edit.patch) owners.set(edit.id, edit.patch.parentId);
  }
  const labels = board.nodes.filter(node => node.labelFor);
  if (!labels.length) return edits;
  const ids = new Set(labels.map(node => node.id));
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  return [
    ...edits.filter(edit => !(edit.type === "updateNode" && ids.has(edit.id) && "parentId" in edit.patch && Object.keys(edit.patch).length === 1)),
    ...labels.flatMap((label): Edit[] => {
      const host = byId.get(label.labelFor!)!;
      const parentId = owners.has(host.id) ? owners.get(host.id) : host.parentId;
      return parentId === label.parentId ? [] : [{ type: "updateNode", id: label.id, patch: { parentId } }];
    }),
  ];
}

export function placementEdits(board: Board, node: BoardNode): Edit[] {
  const placed = { ...node, parentId: parentFor(board.nodes, node) };
  const edits: Edit[] = [{ type: "create", node: placed, rememberShape: true }];
  if (placed.type !== "section") return edits;
  enclose(board, placed, edits);
  return keepLabels(board, edits);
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
  return node.type === "section" ? keepLabels(board, edits) : edits;
}

/** The chosen items with their movable labels and everything inside them. */
export function carriedNodes(board: Board, selection: ReadonlySet<string>) {
  // A shape's movable label travels with it, even when the shape is the only member selected.
  const chosen = board.nodes.filter(node => selection.has(node.id) || (node.labelFor && selection.has(node.labelFor)));
  return withDescendants(board.nodes, chosen.map(node => node.id));
}

/** Everything that travels when the selection moves, with the notes pinned to any of it. */
export function movingNodes(board: Board, selection: ReadonlySet<string>) {
  const ids = carriedNodes(board, selection);
  // A note holds nothing and carries no note, so one pass finds them all.
  for (const node of board.nodes) if (node.pinnedTo && ids.has(node.pinnedTo)) ids.add(node.id);
  return ids;
}

// Only moving roots change ownership. Exclude the whole moving set from drop targets.
// Aligning moves items by different amounts, and leaves some of what it excludes in place.
export function moveEdits(board: Board, ids: Set<string>, delta: Point | ((id: string) => Point), exclude = ids): Edit[] {
  const edits: Edit[] = [];
  const depths = sectionDepths(board.nodes);
  const parents = board.nodes.filter(node => node.type === "section" && !exclude.has(node.id));
  for (const node of board.nodes) {
    if (!ids.has(node.id)) continue;
    const by = typeof delta === "function" ? delta(node.id) : delta;
    const x = node.x + by.x, y = node.y + by.y;
    edits.push({ type: "move", id: node.id, x, y });
    // A movable label keeps its shape's section, wherever the label itself is dragged.
    if (node.labelFor) continue;
    if (!node.parentId || !ids.has(node.parentId)) {
      const parentId = parentFor(parents, { ...node, x, y }, undefined, depths);
      if (parentId !== node.parentId) edits.push({ type: "updateNode", id: node.id, patch: { parentId } });
    }
  }
  for (const node of board.nodes) {
    if (!node.labelFor || !ids.has(node.id) || !ids.has(node.labelFor)) continue;
    const host = board.nodes.find(item => item.id === node.labelFor)!;
    const moved = edits.find((edit): edit is Extract<Edit, { type: "updateNode" }> => edit.type === "updateNode" && edit.id === host.id);
    const parentId = moved && "parentId" in moved.patch ? moved.patch.parentId : host.parentId;
    if (parentId !== node.parentId) edits.push({ type: "updateNode", id: node.id, patch: { parentId } });
  }
  return edits;
}

export function sectionHasEndpoint(section: BoardNode, ids: ReadonlySet<string>, end: EdgePosition) {
  return typeof end === "string" ? ids.has(end) : contains(section, { ...end, width: 0, height: 0 });
}

// World geometry, including outlying legacy children and external bends of internal paths.
export function sectionBounds(board: Board, id?: string, ids = id === undefined ? undefined : subtree(board, id)): Bounds {
  const nodes = new Map(board.nodes.map(node => [node.id, node]));
  const section = id === undefined ? undefined : nodes.get(id);
  if (id !== undefined && section?.type !== "section") throw new Error(`Unknown section ${id}`);
  if (!nodes.size && !board.edges.length) throw new Error("The board is empty.");
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  function include(point: Point) {
    x = Math.min(x, point.x);
    y = Math.min(y, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  for (const node of board.nodes) {
    if (ids && !ids.has(node.id)) continue;
    const box = bounds(node);
    include(box);
    include({ x: box.x + box.width, y: box.y + box.height });
  }
  for (const edge of board.edges) {
    if (section && ids && ![edge.from, edge.to].every(end => sectionHasEndpoint(section, ids, end))) continue;
    const ends = edgeEnds(edge, nodes);
    if (edge.route === "yarn") yarnExtent(...ends).forEach(include);
    else edgePath(edge, ...ends).points.forEach(include);
  }
  return { x, y, width: right - x, height: bottom - y };
}
