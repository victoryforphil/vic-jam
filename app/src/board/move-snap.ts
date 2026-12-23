import { bounds, type Point } from "./geometry.ts";
import type { BoardNode } from "./model.ts";
import type { Corner } from "./resize.ts";
import { sectionHolding } from "./sections.ts";
import { selectionBounds } from "./selection.ts";

type Box = ReturnType<typeof bounds>;
type Axis = keyof Point;
type Match = { id: string; source: number; target: number };
type Hit = { match: Match; box: Box };
export type SnapMatches = Partial<Record<Axis, Match>>;
export type SnapScene = { box: Box; still: BoardNode[] };
/**
 * A corner drag. `place` gives the painted box for any pointer travel, under each item's own limits.
 * A linked box keeps its proportions, so one axis decides both. A group's edge can trail the pointer.
 */
export type ResizeScene = SnapScene & { corner: Corner; fit: "free" | "linked" | "group"; place: (delta: Point) => Box };
export type SnapOptions = { objects: boolean; grid: boolean };
export type SnapGuide = { axis: Axis; at: number; start: number; end: number };
export type Snap = { delta: Point; guides: SnapGuide[]; matches?: SnapMatches };

/** Board units. The dots are drawn at multiples of this, so a snapped corner always sits on one. */
export const gridStep = 20;
// Screen pixels. Letting go takes a little more travel than catching, so guides don't flicker.
const catchDistance = 6, releaseDistance = 10, nearby = 400;
const axes = ["x", "y"] as const;
const across = (axis: Axis): Axis => axis === "x" ? "y" : "x";
const length = (box: Box, axis: Axis) => axis === "x" ? box.width : box.height;
/** Start edge, center line, end edge. */
const lines = (box: Box, axis: Axis) => [0, 0.5, 1].map(part => box[axis] + length(box, axis) * part);

/** What a drag carries, as one box, and everything it leaves behind. */
export function snapScene(nodes: BoardNode[], moving: ReadonlySet<string>): SnapScene | undefined {
  const roots = nodes.filter(node => moving.has(node.id) && !(node.parentId && moving.has(node.parentId)));
  const box = selectionBounds(roots, [], moving);
  return box && { box, still: leftBehind(nodes, moving) };
}

/** A movable label is part of its shape, not something else to line up with. */
export function leftBehind(nodes: BoardNode[], moving: ReadonlySet<string>) {
  return nodes.filter(node => !moving.has(node.id) && !node.labelFor);
}

function gap(a: Box, b: Box, axis: Axis) {
  return Math.max(0, a[axis] - b[axis] - length(b, axis), b[axis] - a[axis] - length(a, axis));
}

/** Line up with what the drop would sit beside: the section under it and that section's contents. */
function targetsBeside(still: BoardNode[], box: Box, view: Box, zoom: number) {
  const home = sectionHolding(still, box);
  return still.filter(node => node.id === home || node.parentId === home)
    .map(node => ({ id: node.id, box: bounds(node) }))
    .filter(target => !gap(view, target.box, "x") && !gap(view, target.box, "y") &&
      Math.max(gap(box, target.box, "x"), gap(box, target.box, "y")) * zoom <= nearby);
}

/** A move lines up any of its three lines. A resize passes the one edge that moves. */
function objectMatch(axis: Axis, box: Box, targets: { id: string; box: Box }[], zoom: number, held?: Match, edge?: number): Hit | undefined {
  const cross = across(axis);
  const sources = lines(box, axis);
  const kept = held && targets.find(target => target.id === held.id);
  if (held && kept && Math.abs(lines(kept.box, axis)[held.target] - sources[held.source]) * zoom <= releaseDistance) {
    return { match: held, box: kept.box };
  }
  let best: Hit | undefined;
  let distance = catchDistance / zoom, clear = Infinity;
  // The nearest line wins, then the target nearest along it, then the one painted last.
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    const away = gap(box, target.box, cross);
    lines(target.box, axis).forEach((line, t) => sources.forEach((source, s) => {
      // In a move, centers meet centers and edges meet edges. Mixing them adds noise, not order.
      if (edge === undefined ? (s === 1) !== (t === 1) : s !== edge) return;
      const off = Math.abs(line - source);
      if (off > distance || (off === distance && away >= clear)) return;
      best = { match: { id: target.id, source: s, target: t }, box: target.box };
      distance = off;
      clear = away;
    }));
  }
  return best;
}

/** Each axis settles on its own: a nearby object first, then the grid, then the pointer. */
export function snapMove({ box, still }: SnapScene, raw: Point, view: Box, zoom: number, options: SnapOptions, held?: SnapMatches): Snap {
  const moving = { ...box, x: box.x + raw.x, y: box.y + raw.y };
  const targets = options.objects ? targetsBeside(still, moving, view, zoom) : [];
  const delta = { ...raw };
  const hits: Partial<Record<Axis, Hit>> = {};
  for (const axis of axes) {
    const hit = objectMatch(axis, moving, targets, zoom, held?.[axis]);
    if (hit) {
      hits[axis] = hit;
      delta[axis] = lines(hit.box, axis)[hit.match.target] - lines(box, axis)[hit.match.source];
    } else if (options.grid) {
      delta[axis] = Math.round(moving[axis] / gridStep) * gridStep - box[axis];
    }
  }
  return { delta, ...aligned({ ...box, x: box.x + delta.x, y: box.y + delta.y }, hits) };
}

/** Guides drawn to the final preview, including any correction on the other axis. */
function aligned(box: Box, hits: Partial<Record<Axis, Hit>>) {
  const matches: SnapMatches = {};
  const guides = axes.flatMap((axis): SnapGuide[] => {
    const hit = hits[axis];
    if (!hit) return [];
    matches[axis] = hit.match;
    const cross = across(axis);
    const from = { start: box[cross], size: length(box, cross) };
    const to = { start: hit.box[cross], size: length(hit.box, cross) };
    return [{ axis, at: lines(hit.box, axis)[hit.match.target], start: Math.min(from.start, to.start),
      end: Math.max(from.start + from.size, to.start + to.size) }];
  });
  return { guides, matches };
}

/**
 * The dragged corner's two edges settle like a move's: a nearby object's edge or center, then the grid, then the pointer.
 * The travel returned goes through the same resize as any other, so minimums and proportions always win,
 * and a guide shows only where the finished box really meets it.
 */
export function snapResize(scene: ResizeScene, raw: Point, view: Box, zoom: number, options: SnapOptions, held?: SnapMatches): Snap {
  const { box, still, corner, fit, place } = scene;
  const loose = place(raw);
  const edge = { x: corner.endsWith("w") ? 0 : 2, y: corner.startsWith("n") ? 0 : 2 };
  const at = (box: Box, axis: Axis) => lines(box, axis)[edge[axis]];
  const targets = options.objects ? targetsBeside(still, loose, view, zoom) : [];
  const hits: Partial<Record<Axis, Hit>> = {};
  for (const axis of axes) hits[axis] = objectMatch(axis, loose, targets, zoom, held?.[axis], edge[axis]);
  const line = (axis: Axis, hit: Hit) => lines(hit.box, axis)[hit.match.target];
  const gridLine = (axis: Axis) => Math.round(at(loose, axis) / gridStep) * gridStep;
  // A Table's width is whole units, so it can stop just short of a line.
  const lands = (box: Box, axis: Axis) => !!hits[axis] && Math.abs(line(axis, hits[axis]) - at(box, axis)) <= 0.5;
  let delta = raw, placed = loose;

  if (fit === "linked") {
    const scaleTo = (axis: Axis, goal: number) => {
      const still = (axis: Axis) => lines(box, axis)[2 - edge[axis]];
      const scale = (goal - still(axis)) / (at(box, axis) - still(axis));
      delta = { x: (at(box, "x") - still("x")) * (scale - 1), y: (at(box, "y") - still("y")) * (scale - 1) };
      placed = place(delta);
    };
    const nearest = (goal: (axis: Axis) => number, among: readonly Axis[]) =>
      [...among].sort((a, b) => Math.abs(goal(a) - at(loose, a)) - Math.abs(goal(b) - at(loose, b)));
    const caught = nearest(axis => line(axis, hits[axis]!), axes.filter(axis => hits[axis]));
    // Stay with the axis already caught, so the size doesn't hop between two lines.
    caught.sort((a, b) => Number(hits[b]!.match === held?.[b]) - Number(hits[a]!.match === held?.[a]));
    const met = caught.some(axis => {
      scaleTo(axis, line(axis, hits[axis]!));
      return lands(placed, axis);
    });
    if (!met) {
      delta = raw;
      placed = loose;
      if (options.grid) {
        const [axis] = nearest(gridLine, axes);
        scaleTo(axis, gridLine(axis));
      }
    }
  } else {
    // At most one line is given up per round, for example one the minimum size keeps out of reach.
    for (;;) {
      const goals: Partial<Point> = {};
      for (const axis of axes) {
        const hit = hits[axis];
        if (hit) goals[axis] = line(axis, hit);
        else if (options.grid) goals[axis] = gridLine(axis);
      }
      ({ delta, box: placed } = reach(scene, raw, goals, at));
      const miss = (axis: Axis) => Math.abs(line(axis, hits[axis]!) - at(placed, axis));
      const [worst] = axes.filter(axis => hits[axis] && !lands(placed, axis)).sort((a, b) => miss(b) - miss(a));
      if (!worst) break;
      delete hits[worst];
    }
  }
  for (const axis of axes) if (!lands(placed, axis)) delete hits[axis];
  return { delta, ...aligned(placed, hits) };
}

/** The pointer travel that brings the moving edges to their goals, or as close as the item allows. */
function reach({ box, fit, place }: ResizeScene, raw: Point, goals: Partial<Point>, at: (box: Box, axis: Axis) => number) {
  const delta = { ...raw };
  for (const axis of axes) if (goals[axis] !== undefined) delta[axis] = goals[axis] - at(box, axis);
  const attempt = (delta: Point) => {
    const box = place(delta);
    const miss = { x: goals.x === undefined ? 0 : goals.x - at(box, "x"), y: goals.y === undefined ? 0 : goals.y - at(box, "y") };
    return { delta, box, miss, total: Math.abs(miss.x) + Math.abs(miss.y) };
  };
  let best = attempt(delta);
  if (fit !== "group") return best;
  // A member that keeps its proportions or minimum moves the edge by less than the pointer. Correct by the rate seen so far.
  const rate = { x: 1, y: 1 };
  for (let i = 0; i < 8 && best.total > 1e-6; i++) {
    const step = { x: best.miss.x / rate.x, y: best.miss.y / rate.y };
    const next = attempt({ x: best.delta.x + step.x, y: best.delta.y + step.y });
    if (next.total >= best.total) break;
    for (const axis of axes) {
      if (step[axis]) rate[axis] = Math.max(0.1, (at(next.box, axis) - at(best.box, axis)) / step[axis]);
    }
    best = next;
  }
  return best;
}
