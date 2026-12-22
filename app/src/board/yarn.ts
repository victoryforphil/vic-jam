import type { Point } from "./geometry.ts";

export const yarnRed = "#a82f36";
export const yarnColors = [yarnRed, "#b9853f", "#4f7d5b", "#3d6896", "#715a8e", "#3c3e42", "#d9d1bf"];

/** Cubic Bézier: start, two controls a third of the way in from each end, end. */
export type Curve = readonly [Point, Point, Point, Point];

export function threadColor(color?: string) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : yarnRed;
}

function mix(color: string, other: string, amount: number) {
  return "#" + [1, 3, 5].map(i => {
    const from = parseInt(color.slice(i, i + 2), 16), to = parseInt(other.slice(i, i + 2), 16);
    return Math.round(from + (to - from) * amount).toString(16).padStart(2, "0");
  }).join("");
}

/**
 * The resting thread, from its two ends alone. Sag follows horizontal span and levels off, so
 * short spans stay taut. A plumb run has no room to sag and bows a little sideways instead.
 */
export function hang(a: Point, b: Point): Curve {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const steep = length ? Math.abs(dy) / length : 0;
  // A cubic peaks at three quarters of its control offset.
  const drop = 110 * (1 - Math.exp(-Math.abs(dx) / 650)) / 0.75;
  const bow = Math.min(14, length * 0.05) * steep ** 4 / 0.75;
  return [
    a,
    { x: a.x + dx / 3 + bow, y: a.y + dy / 3 + drop },
    { x: a.x + dx * 2 / 3 + bow, y: a.y + dy * 2 / 3 + drop },
    b,
  ];
}

export function along([a, c, d, b]: Curve, t: number): Point {
  const s = 1 - t;
  const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return {
    x: w[0] * a.x + w[1] * c.x + w[2] * d.x + w[3] * b.x,
    y: w[0] * a.y + w[1] * c.y + w[2] * d.y + w[3] * b.y,
  };
}

const at = (x: number, y: number) => `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`;

export function curveData([a, c, d, b]: Curve) {
  return `M ${at(a.x, a.y)} C ${at(c.x, c.y)} ${at(d.x, d.y)} ${at(b.x, b.y)}`;
}

export function curvePoints(curve: Curve): Point[] {
  return Array.from({ length: 17 }, (_, i) => along(curve, i / 16));
}

/** Points covering the resting thread and both pin heads with their shadows. */
export function yarnExtent(a: Point, b: Point): Point[] {
  return curvePoints(hang(a, b)).flatMap(({ x, y }) => [
    { x: x - 9, y: y - 9 }, { x: x + 9, y: y + 11 },
  ]);
}

// Slanted ply marks. Count them from the ends, not the swinging curve, so the twist never crawls.
function plies(curve: Curve) {
  const [a, c, d, b] = curve;
  const count = Math.min(1200, Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / 5));
  let marks = "";
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count, s = 1 - t;
    const p = along(curve, t);
    const x = s * s * (c.x - a.x) + 2 * s * t * (d.x - c.x) + t * t * (b.x - d.x);
    const y = s * s * (c.y - a.y) + 2 * s * t * (d.y - c.y) + t * t * (b.y - d.y);
    const size = Math.hypot(x, y) || 1;
    // Half a mark: back along the thread and across it.
    const u = (1.5 * x - 1.2 * y) / size, v = (1.5 * y + 1.2 * x) / size;
    marks += `M ${at(p.x - u, p.y - v)} L ${at(p.x + u, p.y + v)}`;
  }
  return marks || curveData(curve);
}

/** Flat strokes, bottom to top. Screen and static exports share these; no filters or gradients to lose. */
export function yarnStrokes(curve: Curve, color: string) {
  const d = curveData(curve);
  return [
    { d, stroke: "#000000", strokeWidth: 4, opacity: 0.12, transform: "translate(1 2.5)" },
    { d, stroke: mix(color, "#000000", 0.2), strokeWidth: 4.2 },
    { d, stroke: color, strokeWidth: 3 },
    { d: plies(curve), stroke: mix(color, "#ffffff", 0.3), strokeWidth: 0.9, opacity: 0.55 },
  ];
}

/** A matte pushpin seen from above, centered on the attachment point. */
export function pinDiscs(color: string) {
  return [
    { cx: 1.2, cy: 2.8, r: 6.4, fill: "#000000", opacity: 0.16 },
    { cx: 0, cy: 0, r: 6.4, fill: mix(color, "#000000", 0.28) },
    { cx: -0.3, cy: -0.5, r: 4.4, fill: mix(color, "#ffffff", 0.08) },
  ];
}

function tag(name: string, attributes: object) {
  return `<${name} ${Object.entries(attributes).map(([key, value]) =>
    `${key.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}="${value}"`).join(" ")}/>`;
}

/**
 * The resting thread and pins as self-contained SVG, for file exports. Draw pins after every thread. Depends only on saved
 * board data. Every value written here is a number or a checked hex color.
 */
export function yarnSvg(a: Point, b: Point, color?: string) {
  const thread = threadColor(color);
  const strokes = yarnStrokes(hang(a, b), thread).map(stroke => tag("path", stroke)).join("");
  const pins = [a, b].map(p => `<g transform="translate(${at(p.x, p.y)})">${pinDiscs(thread).map(disc => tag("circle", disc)).join("")}</g>`);
  return { thread: `<g fill="none" stroke-linecap="round">${strokes}</g>`, pins: pins.join("") };
}
