import type { Point } from "./model.ts";

/** Shortest chord a curve can bow from. Shorter than this the line stays straight. */
const minChord = 1e-6;
/** Keep a slid elbow this far from either port, in board units. */
export const minStub = 8;

const round = (value: number) => Math.round(value * 100) / 100;
const at = (p: Point) => `${round(p.x)} ${round(p.y)}`;

/** The chord's midpoint, length and unit normal. The normal turns a quarter clockwise on screen. */
export function chord(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  return { length, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, normal: length ? { x: -dy / length, y: dx / length } : { x: 0, y: 0 } };
}

/**
 * A straight connector's curve, as a quadratic Bézier. `bend` is how far the curve's midpoint
 * sits from the chord's midpoint, as a signed fraction of the chord. It does not depend on zoom
 * or on the board's size, so node moves and resizes keep the shape in proportion.
 */
export function bowed(a: Point, b: Point, bend: number) {
  const { length, mid, normal } = chord(a, b);
  if (length < minChord || !Number.isFinite(bend) || !bend) return undefined;
  const offset = bend * length;
  // The curve's midpoint is halfway between the chord's midpoint and the control point.
  const control = { x: mid.x + 2 * offset * normal.x, y: mid.y + 2 * offset * normal.y };
  const apex = { x: mid.x + offset * normal.x, y: mid.y + offset * normal.y };
  const points = Array.from({ length: 17 }, (_, i) => {
    const t = i / 16, s = 1 - t;
    return { x: s * s * a.x + 2 * s * t * control.x + t * t * b.x, y: s * s * a.y + 2 * s * t * control.y + t * t * b.y };
  });
  return { d: `M ${at(a)} Q ${at(control)} ${at(b)}`, x: apex.x, y: apex.y, points };
}

/** A point a fraction of the way along the curve, or along the chord when it is straight. */
export function bowedAt(a: Point, b: Point, bend: number | undefined, t: number): Point {
  const { length, normal } = chord(a, b);
  const base = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  // A quadratic strays from its chord by 4t(1-t) times the midpoint's offset.
  const strays = 4 * t * (1 - t) * (bend ?? 0) * length;
  return { x: base.x + strays * normal.x, y: base.y + strays * normal.y };
}

/** The signed bend that puts the curve, at a fraction of its length, under a point. Zero on the chord. */
export function bendToward(a: Point, b: Point, point: Point, t = 0.5) {
  const { length, normal } = chord(a, b);
  if (length < minChord) return 0;
  const base = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  const bend = ((point.x - base.x) * normal.x + (point.y - base.y) * normal.y) / (4 * t * (1 - t) * length);
  return Math.max(-1, Math.min(1, bend));
}

/** Where the bent route's middle segment sits along its axis, kept clear of both ports. */
export function slideTo(from: number, to: number, fraction: number) {
  const span = to - from;
  const room = Math.min(0.5, minStub / Math.abs(span));
  return from + span * Math.max(room, Math.min(1 - room, fraction));
}

/** A fraction between the two ends for a position along the slide axis. */
export function fractionAt(from: number, to: number, position: number) {
  const span = to - from;
  return span ? (position - from) / span : 0.5;
}

/** Slides need two stubs of room. Closer than that the route stays automatic. */
export const canSlide = (from: number, to: number) => Math.abs(to - from) >= 2 * minStub;
