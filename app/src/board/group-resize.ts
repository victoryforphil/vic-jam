import { bounds, frameWidth, type Point } from "./geometry.ts";
import type { Board, BoardNode, Edit } from "./model.ts";
import { relayout } from "./label-companion.ts";
import { resized, type Corner } from "./resize.ts";
import { moveEdits } from "./sections.ts";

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

/**
 * Where each member lands when its group is scaled about the fixed corner. Positions scale on both axes.
 * Sizes follow each type's own resize rule, so images and symbols keep their proportions, and links, code
 * panels and sections keep their minimums. A text box keeps its font size and reflows to its new width.
 * `room` gives the size a shape needs when its label no longer fits.
 */
export function scaleMembers(nodes: BoardNode[], ids: ReadonlySet<string>, box: Rect, delta: Point, corner: Corner,
  height: (node: BoardNode) => number = node => node.height,
  room: (node: BoardNode) => Pick<Rect, "width" | "height"> | undefined = () => undefined): Map<string, Rect> {
  const next = scaledBox(box, delta, corner);
  const sx = box.width > 0 ? next.width / box.width : 1, sy = box.height > 0 ? next.height / box.height : 1;
  const fixed = { x: corner.endsWith("w") ? box.x + box.width : box.x, y: corner.startsWith("n") ? box.y + box.height : box.y };
  const placed = new Map<string, Rect>();
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    const painted = bounds(node);
    const size = resized(node, { x: painted.width * (sx - 1), y: painted.height * (sy - 1) }, "se");
    const scaled = { ...node, width: size.width, height: size.height };
    if (node.type === "text") scaled.height = height(scaled);
    const needed = room(scaled);
    if (needed) Object.assign(scaled, { width: needed.width, height: needed.height });
    // A framed image's mat grows with it, so keep the painted corner on the scaled point.
    const mat = node.framed ? frameWidth(scaled) : 0;
    placed.set(node.id, {
      x: fixed.x + (painted.x - fixed.x) * sx + mat, y: fixed.y + (painted.y - fixed.y) * sy + mat,
      width: scaled.width, height: scaled.height,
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
export function scaleEdits(board: Board, placed: ReadonlyMap<string, Rect>): Edit[] {
  if (board.nodes.every(node => !placed.has(node.id) || same(node, placed.get(node.id)!))) return [];
  const ids = new Set(placed.keys());
  const after = { ...board, nodes: board.nodes.map(node => placed.has(node.id) ? { ...node, ...placed.get(node.id)! } : node) };
  const owners = new Map<string, string | undefined>();
  for (const edit of moveEdits(after, ids, () => ({ x: 0, y: 0 }))) {
    if (edit.type === "updateNode") owners.set(edit.id, edit.patch.parentId);
  }
  return board.nodes.filter(node => placed.has(node.id)).map(node => ({
    type: "updateNode" as const, id: node.id,
    patch: { ...placed.get(node.id)!, ...(owners.has(node.id) && { parentId: owners.get(node.id) }) },
  }));
}
