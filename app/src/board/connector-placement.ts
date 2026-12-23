import type { Point } from "./model.ts";

export interface Box { left: number; top: number; right: number; bottom: number }

/** A selected connector in screen pixels, measured from the canvas corner. */
export interface ConnectorSpot {
  /** Changes with the selection and the view. The bar holds still while it stays the same. */
  key: string;
  middle: Point;
  line: readonly Point[];
  /** Points the user drags: both ends, and the bend handle when there is one. */
  handles: readonly Point[];
  shapes: readonly Box[];
}

export interface Placement { key: string; center: number; top: number }

const gap = 14;
const handleReach = 18;
const step = 8;

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const grow = (box: Box, by: number): Box =>
  ({ left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by });
const around = (points: readonly Point[]): Box => ({
  left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
  top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)),
});
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), value));

/** Evenly spaced points along the part of a line inside the area. Long lines offscreen cost nothing. */
function samples(line: readonly Point[], area: Box) {
  const points: Point[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const count = Math.min(400, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)));
    for (let n = 0; n <= count; n++) {
      const p = { x: a.x + (b.x - a.x) * n / count, y: a.y + (b.y - a.y) * n / count };
      if (p.x >= area.left && p.x <= area.right && p.y >= area.top && p.y <= area.bottom) points.push(p);
    }
  }
  return points;
}

/** A row just over the bottom tool dock, centered in the open canvas. */
export function placeOverDock(size: { width: number; height: number }, area: Box, key: string): Placement {
  return { key, center: (area.left + area.right) / 2, top: area.bottom - size.height };
}

/**
 * Where a bar sits for a connector. First choice is just above the middle of the line, clear of the label
 * and every drag handle. If nothing above fits, it becomes a row over the bottom tool dock. Only when that
 * row would cover the connector too does it go below or beside the line.
 */
export function placeBeside(size: { width: number; height: number }, area: Box, spot: ConnectorSpot,
  label?: Box, last?: Placement): Placement {
  const { width, height } = size;
  const clear = spot.handles.map(p => grow({ left: p.x, right: p.x, top: p.y, bottom: p.y }, handleReach));
  if (label) clear.push(grow(label, 6));
  const place = (center: number, top: number) => ({
    key: spot.key,
    center: clamp(center, area.left + width / 2, area.right - width / 2),
    top: clamp(top, area.top, area.bottom - height),
  });
  const box = ({ center, top }: Placement): Box =>
    ({ left: center - width / 2, right: center + width / 2, top, bottom: top + height });
  const covered = (at: Placement) => clear.reduce((sum, item) => sum + overlap(box(at), item), 0);

  // A style, route or label change must not move the bar out from under the pointer.
  if (last?.key === spot.key) {
    const held = place(last.center, last.top);
    if (!covered(held)) return held;
  }

  const middle = label ? { x: (label.left + label.right) / 2, y: (label.top + label.bottom) / 2 } : spot.middle;
  const anchor = label ?? grow({ left: middle.x, right: middle.x, top: middle.y, bottom: middle.y }, handleReach);
  const span = around([...spot.line, ...spot.handles, { x: anchor.left, y: anchor.top }, { x: anchor.right, y: anchor.bottom }]);
  // Clear of the shapes the line runs between, for a crowded or zoomed-out board.
  const beside = grow(span, handleReach);
  const outside = spot.shapes.filter(shape => overlap(shape, beside)).reduce((all, shape) => ({
    left: Math.min(all.left, shape.left), right: Math.max(all.right, shape.right),
    top: Math.min(all.top, shape.top), bottom: Math.max(all.bottom, shape.bottom),
  }), span);
  const reaches = [grow(anchor, gap), beside, grow(outside, gap)];
  const shifts = [0, -width / 2, width / 2].map(shift => middle.x + shift);
  const onScreen = middle.x >= area.left && middle.x <= area.right && middle.y >= area.top && middle.y <= area.bottom;
  const above = !onScreen ? [] : reaches.map(reach => reach.top - height).filter(top => top >= area.top)
    .flatMap(top => shifts.map(center => place(center, top)));
  const over = placeOverDock(size, area, spot.key);
  const docked = [place(over.center, over.top)];
  const others = reaches.flatMap(reach => [
    ...shifts.map(center => place(center, reach.bottom)),
    place(reach.right + width / 2, middle.y - height / 2), place(reach.left - width / 2, middle.y - height / 2),
  ]);

  const line = samples(spot.line, area);
  function cost(at: Placement) {
    const bar = box(at), near = grow(bar, 4);
    const away = Math.hypot(
      Math.max(0, bar.left - middle.x, middle.x - bar.right), Math.max(0, bar.top - middle.y, middle.y - bar.bottom));
    return away * 20 + spot.shapes.reduce((sum, shape) => sum + overlap(bar, shape), 0) +
      line.filter(p => p.x > near.left && p.x < near.right && p.y > near.top && p.y < near.bottom).length * 300;
  }
  for (const group of [above, docked, others]) {
    const open = group.filter(at => !covered(at));
    if (open.length) return open.reduce((best, at) => cost(at) < cost(best) ? at : best);
  }
  return [...above, ...docked, ...others].reduce((best, at) => covered(at) < covered(best) ? at : best);
}
