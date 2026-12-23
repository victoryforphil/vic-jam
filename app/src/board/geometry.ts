import type { BoardNode, BoardEdge, EdgePosition, Pin, Point, Side } from "./model.ts";
import { along, curveData, curvePoints, hang } from "./yarn.ts";
import { anchorSpot, shapeKind, shapeSize } from "./shapes.ts";

export type { Point } from "./model.ts";
export type Endpoint = { node: BoardNode; side: Side; pin?: Pin } | { point: Point };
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

/** Where a connector end sits: its free pin, or the middle of the docked side. */
export function attachment(node: BoardNode, side: Side, pin?: Pin) {
  if (!pin) return anchor(node, side);
  const { x, y, width, height } = bounds(node);
  return { x: x + pin.x * width, y: y + pin.y * height };
}

export function edgeEnd(edge: BoardEdge, key: EdgeEnd, nodes: ReadonlyMap<string, BoardNode>): Endpoint {
  const position = edge[key];
  return typeof position === "string"
    ? { node: nodes.get(position)!, side: edge[`${key}Side`]!, pin: edge[`${key}Pin`] }
    : { point: position };
}

export function endpointPoint(end: Endpoint): Point {
  return "node" in end ? attachment(end.node, end.side, end.pin) : end.point;
}

export function edgeEnds(edge: BoardEdge, nodes: ReadonlyMap<string, BoardNode>): [Point, Point] {
  return [endpointPoint(edgeEnd(edge, "from", nodes)), endpointPoint(edgeEnd(edge, "to", nodes))];
}

// Keep the connector gap clear and move to the next free row (or column).
export function adjacentCenter(nodes: BoardNode[], source: BoardNode, side: Side, { width, height }: Pick<BoardNode, "width" | "height"> = source) {
  const horizontal = vectors[side].x !== 0;
  const center = anchor(source, side, 96 + (horizontal ? width : height) / 2);
  const axis = horizontal ? "y" : "x";
  const obstacles = nodes.filter(node => node.type !== "section");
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

export function edgePath(edge: Pick<BoardEdge, "route" | "fromSide" | "toSide">, a: Point, b: Point) {
  if (edge.route === "yarn") {
    const curve = hang(a, b);
    return { d: curveData(curve), ...along(curve, 0.5), points: curvePoints(curve) };
  }
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2;
  const start = "M " + a.x + " " + a.y;
  const end = " L " + b.x + " " + b.y;
  if (edge.route === "straight") return { d: start + end, x, y, points: [a, b] };
  // A free end has no saved side. Bend toward the docked end's axis, or follow the longer span.
  const direction = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "right" : "bottom";
  const fromSide = edge.fromSide ?? (edge.toSide ? opposite[edge.toSide] : direction);
  const toSide = edge.toSide ?? opposite[fromSide];
  const fromX = !!vectors[fromSide].x, toX = !!vectors[toSide].x;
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
  const bend = fromX ? " H " + x + " V " + b.y : " V " + y + " H " + b.x;
  const points = fromX ? [a, { x, y: a.y }, { x, y: b.y }, b] : [a, { x: a.x, y }, { x: b.x, y }, b];
  return { d: start + bend + end, x, y, points };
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
