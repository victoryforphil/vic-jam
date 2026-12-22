import { bounds, type Point } from "./geometry.ts";
import type { BoardNode } from "./model.ts";

type Rect = Point & { width: number; height: number };
type Wire = { link: { id: string }; path: { points: Point[] } };

export function dragRect(start: Point, end: Point): Rect {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

export function crossedThreshold(delta: Point, zoom: number) {
  return Math.hypot(delta.x, delta.y) * zoom > 4;
}

export function toggleItem(selection: ReadonlySet<string>, id: string) {
  const next = new Set(selection);
  if (!next.delete(id)) next.add(id);
  return next;
}

function intersects(rect: Rect, box: Rect) {
  return rect.x <= box.x + box.width && rect.x + rect.width >= box.x &&
    rect.y <= box.y + box.height && rect.y + rect.height >= box.y;
}

function encloses(rect: Rect, box: Rect) {
  return rect.x <= box.x && rect.x + rect.width >= box.x + box.width &&
    rect.y <= box.y && rect.y + rect.height >= box.y + box.height;
}

// Clip the segment parameter to the rectangle on each axis, including shared boundaries.
function crosses(rect: Rect, a: Point, b: Point) {
  let enter = 0, exit = 1;
  for (const axis of ["x", "y"] as const) {
    const lo = rect[axis], hi = lo + (axis === "x" ? rect.width : rect.height);
    const step = b[axis] - a[axis];
    if (!step) {
      if (a[axis] < lo || a[axis] > hi) return false;
      continue;
    }
    const first = (lo - a[axis]) / step, last = (hi - a[axis]) / step;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (enter > exit) return false;
  }
  return true;
}

export function marqueeItems(nodes: BoardNode[], wires: Wire[], rect: Rect, add?: ReadonlySet<string>) {
  const next = new Set(add);
  // A section's interior is also canvas. Enclose the frame to select it without sweeping up its contents by accident.
  for (const node of nodes) {
    if ((node.type === "section" ? encloses : intersects)(rect, bounds(node))) next.add(node.id);
  }
  for (const { link, path: { points } } of wires) {
    if (points.some((point, i) => i > 0 && crosses(rect, points[i - 1], point))) next.add(link.id);
  }
  return next;
}

export function selectionBounds(nodes: BoardNode[], wires: Wire[], ids: ReadonlySet<string>): Rect | undefined {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function include(x: number, y: number) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    const box = bounds(node);
    include(box.x, box.y);
    include(box.x + box.width, box.y + box.height);
  }
  for (const { link, path } of wires) {
    if (ids.has(link.id)) for (const { x, y } of path.points) include(x, y);
  }
  if (left !== Infinity) return { x: left, y: top, width: right - left, height: bottom - top };
}