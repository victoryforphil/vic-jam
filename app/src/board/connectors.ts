import { anchor, bounds, edgePath, nearest, opposite, type Point } from "./geometry.ts";
import type { BoardEdge, BoardNode, Side } from "./model.ts";

// A direct hit beats another shape's snap halo. Break ties in paint order.
export function snapTarget(nodes: BoardNode[], fixed: string | undefined, point: Point, zoom: number) {
  let nearby: BoardNode | undefined;
  let distance = 12 / zoom;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node.id === fixed) continue;
    const box = bounds(node);
    const w = box.width / 2, h = box.height / 2;
    const x = Math.abs(point.x - box.x - w), y = Math.abs(point.y - box.y - h);
    if (x > w + distance || y > h + distance) continue;
    const inside = node.type === "diamond" ? x / w + y / h <= 1
      : node.type === "ellipse" ? (x / w) ** 2 + (y / h) ** 2 <= 1
      : x <= w && y <= h;
    if (inside && node.type !== "section") return node;
    const port = anchor(node, nearest(node, point));
    const gap = Math.hypot(port.x - point.x, port.y - point.y);
    if (gap < distance) {
      distance = gap;
      nearby = node;
    }
  }
  return nearby;
}

export function connectorPreview(fixed: BoardNode, side: Side, route: BoardEdge["route"], end: Point,
  target?: BoardNode, reconnect?: BoardEdge) {
  const movingStart = reconnect?.to === fixed.id;
  const movingSide = target ? nearest(target, end) : opposite[side];
  const stationary = anchor(fixed, side);
  const moving = target ? anchor(target, movingSide) : end;
  const path = movingStart
    ? edgePath({ route, fromSide: movingSide, toSide: side }, moving, stationary)
    : edgePath({ route, fromSide: side, toSide: movingSide }, stationary, moving);
  return { path, moving };
}
