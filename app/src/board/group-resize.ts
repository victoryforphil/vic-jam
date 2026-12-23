import { bounds, type Point } from "./geometry.ts";
import type { Board, BoardNode, Edit } from "./model.ts";
import { relayout } from "./label-companion.ts";
import { keepsProportions, resized, type Corner } from "./resize.ts";
import { movedEnds, moveEdits } from "./sections.ts";

export type Rect = Point & { width: number; height: number };

/** A scaled group never collapses below this, or below its own size if it started smaller. */
const minimumSide = 48;

/** The painted area of every node in the set. Pass the moving set, so a section's contents count. */
export function groupBox(nodes: BoardNode[], ids: ReadonlySet<string>): Rect | undefined {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    const box = bounds(node);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  if (left !== Infinity) return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The pointer drags one corner. The opposite corner stays where it is. */
export function scaledBox(box: Rect, delta: Point, corner: Corner): Rect {
  const west = corner.endsWith("w"), north = corner.startsWith("n");
  const width = Math.max(Math.min(box.width, minimumSide), box.width + (west ? -delta.x : delta.x));
  const height = Math.max(Math.min(box.height, minimumSide), box.height + (north ? -delta.y : delta.y));
  return {
    x: west ? box.x + box.width - width : box.x,
    y: north ? box.y + box.height - height : box.y,
    width, height,
  };
}

type Size = Pick<Rect, "width" | "height">;
/** The height a text box needs at its width. */
type Height = (node: BoardNode) => number;
/** The size a shape needs when its label no longer fits. */
type Room = (node: BoardNode) => Size | undefined;
const ownHeight: Height = node => node.height;
const fits: Room = () => undefined;

// Text, a Table, a folded panel and a note's title or icon take their height from what they show, never from a drag.
const setsHeight = (node: BoardNode) => node.type === "text" || node.collapsed !== undefined ||
  (node.type === "table" && node.view === "table") || (node.type === "note" && node.view !== "document");
const setsWidth = (node: BoardNode) => node.type === "note" && node.view === "icon";

/** A member's size under its own resize rule. It fits the scaled group unless its size is not the drag's to set. */
function memberSize(node: BoardNode, scale: Point, height: Height): Size {
  // Its group has one scale for both axes.
  if (keepsProportions(node)) return { width: node.width * scale.x, height: node.height * scale.y };
  // A Table rounds its width to whole units. Round down, so it never takes room from its neighbor.
  const across = node.type === "table" && node.view === "table" ? Math.floor(node.width * scale.x) : node.width * scale.x;
  const size = resized(node, { x: across - node.width, y: node.height * (scale.y - 1) }, "se");
  // An item that started below its type's minimum keeps its own size instead of jumping up to the minimum.
  const width = Math.min(size.width, Math.max(node.width, across));
  if (node.type === "text") return { width, height: height({ ...node, width }) };
  return { width, height: setsHeight(node) ? size.height : Math.min(size.height, Math.max(node.height, node.height * scale.y)) };
}

/** How far each axis of one member can shrink. Zero where the drag does not set its size. */
function leastScale(node: BoardNode): Point {
  const least = resized(node, { x: -1e6, y: -1e6 }, "se");
  return { x: setsWidth(node) ? 0 : Math.min(1, least.width / node.width), y: setsHeight(node) ? 0 : Math.min(1, least.height / node.height) };
}

/** The smallest scale from `low` up to 1 that passes. 1 is where the drag started, so it always does. */
function smallest(low: number, passes: (scale: number) => boolean) {
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const middle = (low + high) / 2;
    if (passes(middle)) high = middle;
    else low = middle;
  }
  return high;
}

const fixedCorner = (box: Rect, corner: Corner): Point =>
  ({ x: corner.endsWith("w") ? box.x + box.width : box.x, y: corner.startsWith("n") ? box.y + box.height : box.y });

/** A group with an image, drawing or square symbol keeps its proportions, as that member does alone. */
export const linkedScale = (nodes: BoardNode[], ids: ReadonlySet<string>) => nodes.some(node => ids.has(node.id) && keepsProportions(node));

/**
 * The scale of the whole group on each axis. The first member to reach its minimum, or the room its label needs,
 * stops the axis for all of them, so positions never run on without sizes. A member whose size is not the drag's
 * to set, such as a text box's height, stops it only where it would meet the next member.
 */
function groupScale(nodes: BoardNode[], ids: ReadonlySet<string>, box: Rect, delta: Point, corner: Corner, height: Height, room: Room): Point {
  const next = scaledBox(box, delta, corner);
  const wanted = { x: box.width > 0 ? next.width / box.width : 1, y: box.height > 0 ? next.height / box.height : 1 };
  const linked = linkedScale(nodes, ids);
  // Project the pointer onto the diagonal, as for one image.
  if (linked) wanted.x = wanted.y = (next.width * box.width + next.height * box.height) / (box.width ** 2 + box.height ** 2);
  if (wanted.x >= 1 && wanted.y >= 1) return wanted;
  const scale = { ...wanted };
  const fixed = fixedCorner(box, corner);
  // Measure every member outward from the fixed corner, so all four handles are the same case.
  const members = nodes.filter(node => ids.has(node.id) && !(node.labelFor && ids.has(node.labelFor))).map(node => {
    const { x, y, width, height } = bounds(node);
    return { node, x: corner.endsWith("w") ? fixed.x - x - width : x - fixed.x, y: corner.startsWith("n") ? fixed.y - y - height : y - fixed.y,
      width, height };
  });
  type Member = typeof members[number];
  for (const { node } of members) {
    const least = leastScale(node);
    scale.x = Math.max(scale.x, least.x);
    scale.y = Math.max(scale.y, least.y);
  }
  const needs = (node: BoardNode, by: Point) => room({ ...node, ...memberSize(node, by, height) });
  const tight: BoardNode[] = [];
  for (const { node } of members) {
    const need = needs(node, scale);
    if (!need) continue;
    if (keepsProportions(node)) {
      const least = smallest(Math.max(scale.x, scale.y), by => !needs(node, { x: by, y: by }));
      scale.x = Math.max(scale.x, least);
      scale.y = Math.max(scale.y, least);
    } else {
      // The least width of a label does not depend on the shape. Its height does, so settle that below.
      scale.x = Math.max(scale.x, Math.min(1, need.width / node.width));
      tight.push(node);
    }
  }
  const beyond = (a: Member, b: Member, axis: "x" | "y") => a[axis] + (axis === "x" ? a.width : a.height) <= b[axis];
  for (const icon of members.filter(({ node }) => setsWidth(node))) {
    for (const other of members) {
      // Items also apart vertically are settled with the heights.
      if (beyond(icon, other, "x") && !beyond(icon, other, "y") && !beyond(other, icon, "y")) {
        scale.x = Math.max(scale.x, icon.width / (other.x - icon.x));
      }
    }
  }
  const tall = members.filter(({ node }) => setsHeight(node));
  const base = scale.y;
  /** The least vertical scale at this horizontal one, since narrower text is taller. */
  const down = (x: number) => {
    let y = base;
    for (const node of tight) y = Math.max(y, (needs(node, { x, y: base })?.height ?? 0) / node.height);
    const end = (item: Member) => item.x * x + (setsWidth(item.node) ? item.width : item.width * x);
    for (const item of tall) {
      const below = members.filter(other => beyond(item, other, "y") &&
        end(item) > other.x * x + 1e-6 && end(other) > item.x * x + 1e-6);
      if (!below.length) continue;
      const { height: needed } = memberSize(item.node, { x, y: 1 }, height);
      for (const other of below) y = Math.max(y, needed / (other.y - item.y));
    }
    return y;
  };
  if (linked) {
    const low = Math.max(scale.x, scale.y);
    const by = down(low) <= low ? low : smallest(low, by => down(by) <= by);
    return { x: by, y: by };
  }
  const most = Math.max(1, wanted.y);
  // Where even the full height is too little for the narrower text, the width stops first.
  if (scale.x < 1 && down(scale.x) > most) scale.x = smallest(scale.x, x => down(x) <= most);
  return { x: scale.x, y: Math.min(most, down(scale.x)) };
}

/**
 * Where each member lands when its group is scaled about the fixed corner. Positions and sizes share one scale on
 * each axis, or one scale for both if a member keeps its proportions. A text box keeps its font size and reflows
 * to its new width.
 */
export function scaleMembers(nodes: BoardNode[], ids: ReadonlySet<string>, box: Rect, delta: Point, corner: Corner,
  height: Height = ownHeight, room: Room = fits): Map<string, Rect> {
  return placeMembers(nodes, ids, fixedCorner(box, corner), groupScale(nodes, ids, box, delta, corner, height, room), corner, height, room);
}

/** `scaleMembers`, with the free ends of lines that scale with the members. */
export function scaleGroup(board: Board, ids: ReadonlySet<string>, box: Rect, delta: Point, corner: Corner, height: Height = ownHeight, room: Room = fits) {
  const fixed = fixedCorner(box, corner), scale = groupScale(board.nodes, ids, box, delta, corner, height, room);
  return {
    placed: placeMembers(board.nodes, ids, fixed, scale, corner, height, room),
    ends: movedEnds(board, ids, end => ({ x: fixed.x + (end.x - fixed.x) * scale.x, y: fixed.y + (end.y - fixed.y) * scale.y })),
  };
}

function placeMembers(nodes: BoardNode[], ids: ReadonlySet<string>, fixed: Point, scale: Point, corner: Corner, height: Height, room: Room) {
  const placed = new Map<string, Rect>();
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    const before = bounds(node);
    const size = memberSize(node, scale, height);
    const needed = room({ ...node, ...size });
    if (needed) Object.assign(size, { width: needed.width, height: needed.height });
    // Keep the painted corner nearest the fixed one on its scaled point. A framed image's mat grows with it.
    const after = bounds({ ...node, x: 0, y: 0, ...size });
    placed.set(node.id, {
      x: (corner.endsWith("w") ? fixed.x + (before.x + before.width - fixed.x) * scale.x - after.width
        : fixed.x + (before.x - fixed.x) * scale.x) - after.x,
      y: (corner.startsWith("n") ? fixed.y + (before.y + before.height - fixed.y) * scale.y - after.height
        : fixed.y + (before.y - fixed.y) * scale.y) - after.y,
      ...size,
    });
  }
  // A movable label keeps its place in its shape's box and re-wraps to the shape's new width.
  for (const node of nodes) {
    const host = node.labelFor ? nodes.find(item => item.id === node.labelFor) : undefined;
    const after = host && placed.get(host.id);
    if (node.labelFor && after && ids.has(node.id)) placed.set(node.id, relayout(node, host, after, height));
  }
  // A pinned note that is not being scaled keeps its size and follows the middle of its host.
  for (const node of nodes) {
    const host = node.pinnedTo && !ids.has(node.id) ? nodes.find(item => item.id === node.pinnedTo) : undefined;
    const after = host && placed.get(host.id);
    if (!host || !after) continue;
    placed.set(node.id, {
      x: node.x + after.x + after.width / 2 - host.x - host.width / 2, y: node.y + after.y + after.height / 2 - host.y - host.height / 2,
      width: node.width, height: node.height,
    });
  }
  return placed;
}

const same = (node: BoardNode, rect: Rect) =>
  node.x === rect.x && node.y === rect.y && node.width === rect.width && node.height === rect.height;

/**
 * One batch for the whole group, empty when nothing changed. Members whose section is also scaled keep it.
 * Only roots of the scaled set can change owner, as for a move, judged on the new geometry and only
 * against sections that are not scaling.
 */
export function scaleEdits(board: Board, placed: ReadonlyMap<string, Rect>, ends: ReturnType<typeof movedEnds> = new Map()): Edit[] {
  if (board.nodes.every(node => !placed.has(node.id) || same(node, placed.get(node.id)!))) return [];
  const ids = new Set(placed.keys());
  const after = { ...board, nodes: board.nodes.map(node => placed.has(node.id) ? { ...node, ...placed.get(node.id)! } : node) };
  const owners = new Map<string, string | undefined>();
  for (const edit of moveEdits(after, ids, () => ({ x: 0, y: 0 }))) {
    if (edit.type === "updateNode") owners.set(edit.id, edit.patch.parentId);
  }
  return [
    ...board.nodes.filter(node => placed.has(node.id)).map(node => ({
      type: "updateNode" as const, id: node.id,
      patch: { ...placed.get(node.id)!, ...(owners.has(node.id) && { parentId: owners.get(node.id) }) },
    })),
    ...[...ends].map(([id, patch]) => ({ type: "updateEdge" as const, id, patch })),
  ];
}
