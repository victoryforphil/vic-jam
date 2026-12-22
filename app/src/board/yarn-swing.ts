import type { Point } from "./geometry.ts";
import type { Curve } from "./yarn.ts";

/**
 * How far each control point trails its resting place, and how fast. Two damped springs, slightly
 * out of step, give a belly that lags, passes center once or twice and stops. Nothing here is saved.
 */
export interface Swing {
  offset: [Point, Point];
  speed: [Point, Point];
}

export const still = (): Swing => ({
  offset: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
  speed: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
});

const span = ([a, , , b]: Curve) => Math.hypot(b.x - a.x, b.y - a.y);

/** The ends moved: hold the belly where it was, within reach of the new curve. */
export function pull(swing: Swing, before: Curve, after: Curve) {
  // A long undo or a flick would otherwise fling the thread across the board.
  const reach = Math.min(64, 4 + span(after) * 0.28);
  for (const i of [0, 1] as const) {
    const offset = swing.offset[i];
    offset.x += before[i + 1].x - after[i + 1].x;
    offset.y += before[i + 1].y - after[i + 1].y;
    const length = Math.hypot(offset.x, offset.y);
    if (length > reach) {
      offset.x *= reach / length;
      offset.y *= reach / length;
    }
  }
}

const tick = 1 / 120;

/** Advance by elapsed seconds. Returns false once at rest, with every offset exactly zero. */
export function swingOn(swing: Swing, rest: Curve, seconds: number) {
  // Longer threads swing slower. Cap the catch-up after a stalled frame.
  const pace = Math.max(6.5, 12 - span(rest) / 130);
  for (let left = Math.min(seconds, 0.05); left > 0; left -= tick) {
    const dt = Math.min(tick, left);
    for (const i of [0, 1] as const) {
      const offset = swing.offset[i], speed = swing.speed[i];
      const w = pace * (i ? 1.16 : 1);
      speed.x += (-w * w * offset.x - 0.56 * w * speed.x) * dt;
      // Yarn hangs more than it bounces.
      speed.y += (-w * w * offset.y - 0.95 * w * speed.y) * dt;
      offset.x += speed.x * dt;
      offset.y += speed.y * dt;
    }
  }
  const moving = [0, 1].some(i => Math.hypot(swing.offset[i].x, swing.offset[i].y) > 0.2 ||
    Math.hypot(swing.speed[i].x, swing.speed[i].y) > 2);
  if (!moving) Object.assign(swing, still());
  return moving;
}

export function swung([a, c, d, b]: Curve, { offset: [p, q] }: Swing): Curve {
  return [a, { x: c.x + p.x, y: c.y + p.y }, { x: d.x + q.x, y: d.y + q.y }, b];
}
