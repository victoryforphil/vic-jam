import { bounds, type Point } from "./geometry.ts";
import type { BoardNode } from "./model.ts";
import { sectionHolding } from "./sections.ts";
import { selectionBounds } from "./selection.ts";

type Box = ReturnType<typeof bounds>;
type Axis = keyof Point;
type Match = { id: string; source: number; target: number };
export type SnapMatches = Partial<Record<Axis, Match>>;
export type SnapScene = { box: Box; still: BoardNode[] };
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
  return box && { box, // A movable label is part of its shape, not something else to line up with.
    still: nodes.filter(node => !moving.has(node.id) && !node.labelFor) };
}

function gap(a: Box, b: Box, axis: Axis) {
  return Math.max(0, a[axis] - b[axis] - length(b, axis), b[axis] - a[axis] - length(a, axis));
}

function objectMatch(axis: Axis, box: Box, targets: { id: string; box: Box }[], zoom: number, held?: Match) {
  const cross = across(axis);
  const sources = lines(box, axis);
  const kept = held && targets.find(target => target.id === held.id);
  if (held && kept && Math.abs(lines(kept.box, axis)[held.target] - sources[held.source]) * zoom <= releaseDistance) {
    return { match: held, box: kept.box };
  }
  let best: { match: Match; box: Box } | undefined;
  let distance = catchDistance / zoom, clear = Infinity;
  // The nearest line wins, then the target nearest along it, then the one painted last.
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    const away = gap(box, target.box, cross);
    lines(target.box, axis).forEach((line, t) => sources.forEach((source, s) => {
      // Centers meet centers and edges meet edges. Mixing them adds noise, not order.
      if ((s === 1) !== (t === 1)) return;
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
  // Line up with what the drop would sit beside: the section under it and that section's contents.
  const home = options.objects ? sectionHolding(still, moving) : undefined;
  const targets = !options.objects ? [] : still.filter(node => node.id === home || node.parentId === home)
    .map(node => ({ id: node.id, box: bounds(node) }))
    .filter(target => !gap(view, target.box, "x") && !gap(view, target.box, "y") &&
      Math.max(gap(moving, target.box, "x"), gap(moving, target.box, "y")) * zoom <= nearby);
  const delta = { ...raw };
  const matches: SnapMatches = {};
  const hits = axes.map(axis => {
    const hit = objectMatch(axis, moving, targets, zoom, held?.[axis]);
    if (hit) {
      matches[axis] = hit.match;
      delta[axis] = lines(hit.box, axis)[hit.match.target] - lines(box, axis)[hit.match.source];
    } else if (options.grid) {
      delta[axis] = Math.round(moving[axis] / gridStep) * gridStep - box[axis];
    }
    return hit;
  });
  // Draw to the final preview, including any correction on the other axis.
  const guides = axes.flatMap((axis, i): SnapGuide[] => {
    const hit = hits[i];
    if (!hit) return [];
    const cross = across(axis);
    const from = { start: box[cross] + delta[cross], size: length(box, cross) };
    const to = { start: hit.box[cross], size: length(hit.box, cross) };
    return [{ axis, at: lines(hit.box, axis)[hit.match.target], start: Math.min(from.start, to.start),
      end: Math.max(from.start + from.size, to.start + to.size) }];
  });
  return { delta, guides, matches };
}
