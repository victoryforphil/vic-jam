import type { BoardNode, BoardEdge, Side } from "./model.ts";

export type Point = { x: number; y: number };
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
  return {
    x: x + width / 2 + v.x * (width / 2 + gap),
    y: y + height / 2 + v.y * (height / 2 + gap),
  };
}

export function nearest(node: BoardNode, point: Point) {
  const distance = (side: Side) => {
    const p = anchor(node, side);
    return Math.hypot(point.x - p.x, point.y - p.y);
  };
  return sides.reduce((a, b) => (distance(a) < distance(b) ? a : b));
}

export function edgePath(edge: Pick<BoardEdge, "route" | "fromSide" | "toSide">, a: Point, b: Point) {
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
