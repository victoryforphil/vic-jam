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

export function anchor(node: BoardNode, side: Side, gap = 0) {
  const v = vectors[side];
  return {
    x: node.x + node.width / 2 + v.x * (node.width / 2 + gap),
    y: node.y + node.height / 2 + v.y * (node.height / 2 + gap),
  };
}

export function nearest(node: BoardNode, point: Point) {
  const distance = (side: Side) => {
    const p = anchor(node, side);
    return Math.hypot(point.x - p.x, point.y - p.y);
  };
  return sides.reduce((a, b) => (distance(a) < distance(b) ? a : b));
}

export function edgePath(edge: BoardEdge, a: Point, b: Point) {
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
  const bend = fromX ? " H " + x + " V " + b.y : " V " + y + " H " + b.x;
  return { d: start + bend + end, x, y };
}

export function makeNode(type: BoardNode["type"], center: Point, width = 168, height = 96): BoardNode {
  return {
    id: crypto.randomUUID(),
    type,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    label: "",
    fill: "#ffffff",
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
