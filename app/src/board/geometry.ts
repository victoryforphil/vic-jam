import type { BoardNode, BoardEdge, Pin, Side } from "./model.ts";
import { along, curveData, hang } from "./yarn.ts";

export type Point = { x: number; y: number };
export const sides: Side[] = ["left", "top", "right", "bottom"];
export const opposite: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };
export const vectors: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

export function anchor(node: BoardNode, side: Side, gap = 0) {
  const v = vectors[side];
  return {
    x: node.x + node.width / 2 + v.x * (node.width / 2 + gap),
    y: node.y + node.height / 2 + v.y * (node.height / 2 + gap),
  };
}

/** Where a connector end sits: its free pin, or the middle of the docked side. */
export function attachment(node: BoardNode, side: Side, pin?: Pin) {
  return pin ? { x: node.x + pin.x * node.width, y: node.y + pin.y * node.height } : anchor(node, side);
}

export function edgeEnds(edge: BoardEdge, from: BoardNode, to: BoardNode): [Point, Point] {
  return [attachment(from, edge.fromSide, edge.fromPin), attachment(to, edge.toSide, edge.toPin)];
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
    return { d: curveData(curve), ...along(curve, 0.5) };
  }
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2;
  const start = "M " + a.x + " " + a.y;
  const end = " L " + b.x + " " + b.y;
  if (edge.route === "straight") return { d: start + end, x, y };
  const fromX = !!vectors[edge.fromSide].x,
    toX = !!vectors[edge.toSide].x;
  if (fromX !== toX) {
    const corner = fromX ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    const long = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    return {
      d: start + " L " + corner.x + " " + corner.y + end,
      x: long ? x : corner.x,
      y: long ? corner.y : y,
    };
  }
  // Two ports on the same side need the bend outside both shapes.
  if (edge.fromSide === edge.toSide) {
    const v = vectors[edge.fromSide];
    const outside = fromX ? x + v.x * (Math.abs(a.x - b.x) / 2 + 32)
      : y + v.y * (Math.abs(a.y - b.y) / 2 + 32);
    return fromX
      ? { d: start + " H " + outside + " V " + b.y + end, x: outside, y }
      : { d: start + " V " + outside + " H " + b.x + end, x, y: outside };
  }
  const bend = fromX ? " H " + x + " V " + b.y : " V " + y + " H " + b.x;
  return { d: start + bend + end, x, y };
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

export function makeEdge(
  from: string,
  fromSide: Side,
  to: string,
  toSide: Side,
  route: BoardEdge["route"],
): BoardEdge {
  return { id: crypto.randomUUID(), from, fromSide, to, toSide, route, label: "" };
}
