import type { BoardNode, BoardEdge, EdgePosition, Pin, Point, Side } from "./model.ts";
import { along, curveData, curvePoints, hang } from "./yarn.ts";
import { anchorSpot, hasSides, shapeKind, shapeSize } from "./shapes.ts";
import { bendToward, bowed, bowedAt, canSlide, chord, fractionAt, slideTo } from "./route.ts";

export type { Point } from "./model.ts";
export type Endpoint = { node: BoardNode; side: Side; at?: number; pin?: Pin } | { point: Point };
export type EdgeEnd = "from" | "to";
export const sides: Side[] = ["left", "top", "right", "bottom"];
export const opposite: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };
export const vectors: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

// Scale the mat with its image so a card keeps its proportions at any size.
export const frameWidth = (node: BoardNode) => 0.055 * Math.min(node.width, node.height);

// The painted area. A frame sits outside the stored image rectangle, which never changes.
export function bounds(node: BoardNode) {
  const mat = node.framed ? frameWidth(node) : 0;
  return { x: node.x - mat, y: node.y - mat, width: node.width + 2 * mat, height: node.height + 2 * mat };
}

export function anchor(node: BoardNode, side: Side, gap = 0) {
  const v = vectors[side];
  const { x, y, width, height } = bounds(node);
  // Library artwork has its own connection points, often inside the box.
  const spot = anchorSpot(node, side);
  if (spot) return { x: x + spot.x * width + v.x * gap, y: y + spot.y * height + v.y * gap };
  return {
    x: x + width / 2 + v.x * (width / 2 + gap),
    y: y + height / 2 + v.y * (height / 2 + gap),
  };
}

/**
 * A spot along a side, on the painted outline. `at` runs from 0 at the top or left end to 1.
 * The four sides of an ellipse are quarter arcs and those of a diamond meet halfway along its edges,
 * so on every shape the sides cover the outline once and 0.5 is the ordinary anchor.
 */
export function sideSpot(node: BoardNode, side: Side, at = 0.5): Point {
  if (at === 0.5 || !hasSides(node)) return anchor(node, side);
  const { x, y, width, height } = bounds(node), v = vectors[side], d = at - 0.5;
  const [out, across] = node.type === "ellipse" ? [Math.cos(d * Math.PI / 2), Math.sin(d * Math.PI / 2)]
    : node.type === "diamond" ? [1 - Math.abs(d), d] : [1, 2 * d];
  return {
    x: x + width / 2 * (1 + (v.x ? v.x * out : across)),
    y: y + height / 2 * (1 + (v.y ? v.y * out : across)),
  };
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The position along one side closest to a point. */
function alongSide(node: BoardNode, side: Side, point: Point) {
  const { x, y, width, height } = bounds(node), v = vectors[side];
  const nx = (point.x - x - width / 2) / (width / 2), ny = (point.y - y - height / 2) / (height / 2);
  const out = v.x ? nx * v.x : ny * v.y, across = v.x ? ny : nx;
  if (node.type === "ellipse") return clamp(0.5 + Math.atan2(across, out) / (Math.PI / 2));
  if (node.type !== "diamond") return clamp(0.5 + across / 2);
  // Each half of the side is a straight run from the corner. Drop a perpendicular onto the half the point is on.
  const deep = v.x ? width : height, wide = v.x ? height : width;
  return 0.5 + Math.sign(across) * Math.min(0.5, Math.max(0,
    (Math.abs(across) * wide ** 2 + (1 - out) * deep ** 2) / (wide ** 2 + deep ** 2)));
}

/** The closest place on a node's outline, as a side and a position along it. */
export function nearestSpot(node: BoardNode, point: Point) {
  return sides.map(side => {
    const at = hasSides(node) ? alongSide(node, side, point) : 0.5;
    const spot = sideSpot(node, side, at);
    return { side, at, distance: Math.hypot(spot.x - point.x, spot.y - point.y) };
  }).reduce((a, b) => b.distance < a.distance ? b : a);
}

/** Where a connector end sits: its free pin, or its place along the docked side. */
export function attachment(node: BoardNode, side: Side, pin?: Pin, at?: number) {
  if (!pin) return sideSpot(node, side, at);
  const { x, y, width, height } = bounds(node);
  return { x: x + pin.x * width, y: y + pin.y * height };
}

export function edgeEnd(edge: BoardEdge, key: EdgeEnd, nodes: ReadonlyMap<string, BoardNode>): Endpoint {
  const position = edge[key];
  return typeof position === "string"
    ? { node: nodes.get(position)!, side: edge[`${key}Side`]!, at: edge[`${key}At`], pin: edge[`${key}Pin`] }
    : { point: position };
}

export function endpointPoint(end: Endpoint): Point {
  return "node" in end ? attachment(end.node, end.side, end.pin, end.at) : end.point;
}

/** Free pins at the places a connector's ends hold along their sides, for a route that has pins instead. */
export function pinnedSpots(edge: BoardEdge, nodes: ReadonlyMap<string, BoardNode>): Pick<BoardEdge, "fromPin" | "toPin"> {
  const pins: ReturnType<typeof pinnedSpots> = {};
  for (const key of ["from", "to"] as const) {
    const end = edgeEnd(edge, key, nodes);
    if (!("node" in end) || end.at === undefined) continue;
    const { x, y, width, height } = bounds(end.node), spot = sideSpot(end.node, end.side, end.at);
    pins[`${key}Pin`] = { x: clamp((spot.x - x) / width), y: clamp((spot.y - y) / height) };
  }
  return pins;
}

export function edgeEnds(edge: BoardEdge, nodes: ReadonlyMap<string, BoardNode>): [Point, Point] {
  return [endpointPoint(edgeEnd(edge, "from", nodes)), endpointPoint(edgeEnd(edge, "to", nodes))];
}

// Keep the connector gap clear and move to the next free row (or column).
export function adjacentCenter(nodes: BoardNode[], source: BoardNode, side: Side, { width, height }: Pick<BoardNode, "width" | "height"> = source) {
  const horizontal = vectors[side].x !== 0;
  const center = anchor(source, side, 96 + (horizontal ? width : height) / 2);
  const axis = horizontal ? "y" : "x";
  const obstacles = nodes.filter(node => node.type !== "section" && !node.labelFor);
  for (const node of obstacles.sort((a, b) => a[axis] - b[axis])) {
    if (center.x + width / 2 + 12 <= node.x || center.x - width / 2 >= node.x + node.width + 12 ||
        center.y + height / 2 + 12 <= node.y || center.y - height / 2 >= node.y + node.height + 12) continue;
    if (horizontal) center.y = node.y + node.height + 24 + height / 2;
    else center.x = node.x + node.width + 24 + width / 2;
  }
  return center;
}

export function nearest(node: BoardNode, point: Point) {
  const distance = (side: Side) => {
    const p = anchor(node, side);
    return Math.hypot(point.x - p.x, point.y - p.y);
  };
  return sides.reduce((a, b) => (distance(a) < distance(b) ? a : b));
}

type RouteFields = Pick<BoardEdge, "route" | "fromSide" | "toSide" | "bend" | "bendAt">;

// A free end has no saved side. Bend toward the docked end's axis, or follow the longer span.
function bentSides(edge: RouteFields, a: Point, b: Point) {
  const direction = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "right" : "bottom";
  const fromSide = edge.fromSide ?? (edge.toSide ? opposite[edge.toSide] : direction);
  const toSide = edge.toSide ?? opposite[fromSide];
  return { fromSide, toSide, fromX: !!vectors[fromSide].x, toX: !!vectors[toSide].x };
}

export function edgePath(edge: RouteFields, a: Point, b: Point) {
  if (edge.route === "yarn") {
    const curve = hang(a, b);
    return { d: curveData(curve), ...along(curve, 0.5), points: curvePoints(curve) };
  }
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2;
  const start = "M " + a.x + " " + a.y;
  const end = " L " + b.x + " " + b.y;
  if (edge.route === "straight") {
    const curved = edge.bend ? bowed(a, b, edge.bend) : undefined;
    return curved ?? { d: start + end, x, y, points: [a, b] };
  }
  const { fromSide, toSide, fromX, toX } = bentSides(edge, a, b);
  if (fromX !== toX) {
    const corner = fromX ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const long = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    return {
      d: start + " L " + corner.x + " " + corner.y + end,
      x: long ? x : corner.x,
      y: long ? corner.y : y,
      points: [a, corner, b],
    };
  }
  // Two ports on the same side need the bend outside both shapes.
  if (fromSide === toSide) {
    const v = vectors[fromSide];
    const outside = fromX ? x + v.x * (Math.abs(a.x - b.x) / 2 + 32)
      : y + v.y * (Math.abs(a.y - b.y) / 2 + 32);
    return fromX
      ? { d: start + " H " + outside + " V " + b.y + end, x: outside, y,
          points: [a, { x: outside, y: a.y }, { x: outside, y: b.y }, b] }
      : { d: start + " V " + outside + " H " + b.x + end, x, y: outside,
          points: [a, { x: a.x, y: outside }, { x: b.x, y: outside }, b] };
  }
  // The middle segment slides along the span between the ends, never closer than a stub to either port.
  const slid = edge.bendAt !== undefined && (fromX ? canSlide(a.x, b.x) : canSlide(a.y, b.y));
  const mx = slid && fromX ? slideTo(a.x, b.x, edge.bendAt!) : x;
  const my = slid && !fromX ? slideTo(a.y, b.y, edge.bendAt!) : y;
  const bend = fromX ? " H " + mx + " V " + b.y : " V " + my + " H " + b.x;
  const points = fromX ? [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b] : [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
  return { d: start + bend + end, x: mx, y: my, points };
}

/**
 * What a selected connector can adjust by hand. The handle sits at the middle of the line, or a quarter of
 * the way along when a label would cover it. Yarn, L-shaped and same-side elbows, and coincident ends have none.
 */
export type RouteHandle = { kind: "curve" | "slide"; axis?: "x" | "y"; x: number; y: number; t: number };

export function routeHandle(edge: RouteFields, a: Point, b: Point, labeled = false): RouteHandle | undefined {
  const t = labeled ? 0.25 : 0.5;
  if (edge.route === "straight") {
    if (chord(a, b).length < 1e-6) return undefined;
    return { kind: "curve", t, ...bowedAt(a, b, edge.bend, t) };
  }
  if (edge.route !== "bent") return undefined;
  const { fromSide, toSide, fromX, toX } = bentSides(edge, a, b);
  if (fromX !== toX || fromSide === toSide) return undefined;
  if (!(fromX ? canSlide(a.x, b.x) : canSlide(a.y, b.y))) return undefined;
  const { points: [, p, q] } = edgePath(edge, a, b);
  // The label sits on the middle of the segment. Lie a quarter of the way along it instead.
  return { kind: "slide", axis: fromX ? "x" : "y", t, x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/** The saved adjustment that puts a connector's handle under a point, or none when it is back on the automatic route. */
export function adjustRoute(edge: RouteFields, a: Point, b: Point, point: Point, zoom: number, labeled = false):
  Pick<BoardEdge, "bend" | "bendAt"> | undefined {
  const handle = routeHandle(edge, a, b, labeled);
  if (!handle) return undefined;
  // A drag that ends within a few screen pixels of the automatic route restores it.
  const near = 5 / zoom;
  if (handle.kind === "curve") {
    const bend = bendToward(a, b, point, handle.t);
    return { bend: Math.abs(bend) * chord(a, b).length <= near ? undefined : bend, bendAt: undefined };
  }
  const x = handle.axis === "x";
  const [from, to, value] = x ? [a.x, b.x, point.x] : [a.y, b.y, point.y];
  const position = slideTo(from, to, fractionAt(from, to, value));
  return { bend: undefined, bendAt: Math.abs(position - (from + to) / 2) <= near ? undefined : fractionAt(from, to, position) };
}

export function makeNode(type: BoardNode["type"], center: Point,
  width = type === "section" ? 400 : 168, height = type === "section" ? 260 : 96): BoardNode {
  return {
    id: crypto.randomUUID(),
    type,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    label: type === "section" ? "Section" : "",
    fill: type === "section" ? undefined : "#ffffff",
  };
}

/** A shape by library ID or native tool name, at its natural size unless told otherwise. */
export function makeShape(id: string, center: Point, size: Partial<Pick<BoardNode, "width" | "height">> = {}): BoardNode {
  const natural = shapeSize(id);
  let { width = natural.width, height = natural.height } = size;
  if (natural.width === natural.height) width = height = Math.max(width, height);
  return { ...makeNode("box", center, width, height), ...shapeKind(id) };
}

export function makeEdge(
  from: EdgePosition,
  fromSide: Side | undefined,
  to: EdgePosition,
  toSide: Side | undefined,
  route: BoardEdge["route"],
): BoardEdge {
  return { id: crypto.randomUUID(), from, fromSide, to, toSide, route, label: "" };
}
