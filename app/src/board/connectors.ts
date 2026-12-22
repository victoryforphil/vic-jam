import { anchor, attachment, bounds, edgePath, nearest, opposite, type Point } from "./geometry.ts";
import type { BoardEdge, BoardNode, Pin, Side } from "./model.ts";

// A direct hit beats another shape's snap halo. Break ties in paint order.
// Pins can also land on a section's open surface, behind anything else within reach.
export function snapTarget(nodes: BoardNode[], fixed: string | undefined, point: Point, zoom: number, pinning = false) {
  let nearby: BoardNode | undefined, surface: BoardNode | undefined;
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
    if (inside && pinning && (!surface || node.width * node.height < surface.width * surface.height)) surface = node;
    const port = anchor(node, nearest(node, point));
    const gap = Math.hypot(port.x - point.x, port.y - point.y);
    if (gap < distance) {
      distance = gap;
      nearby = node;
    }
  }
  return nearby ?? surface;
}

/** Yarn docks within reach of a side's midpoint and pins anywhere else. Other routes always dock. */
export function attach(node: BoardNode, point: Point, zoom: number, route: BoardEdge["route"]): { side: Side; pin?: Pin } {
  const side = nearest(node, point);
  if (route !== "yarn") return { side };
  const port = anchor(node, side);
  const box = bounds(node);
  const reach = Math.min(14 / zoom, Math.min(box.width, box.height) * 0.22);
  const x = (point.x - box.x) / box.width, y = (point.y - box.y) / box.height;
  const outside = Math.min(x, y) < 0 || Math.max(x, y) > 1;
  if (outside || Math.hypot(port.x - point.x, port.y - point.y) <= reach) return { side };
  return { side, pin: { x, y } };
}

export function connectorPreview(fixed: BoardNode, held: { side: Side; pin?: Pin }, route: BoardEdge["route"], end: Point,
  zoom: number, target?: BoardNode, reconnect?: BoardEdge) {
  const movingStart = reconnect?.to === fixed.id;
  const drop = target ? attach(target, end, zoom, route) : { side: opposite[held.side] };
  const stationary = attachment(fixed, held.side, held.pin);
  const moving = target ? attachment(target, drop.side, drop.pin) : end;
  const ends: [Point, Point] = movingStart ? [moving, stationary] : [stationary, moving];
  const path = movingStart
    ? edgePath({ route, fromSide: drop.side, toSide: held.side }, ...ends)
    : edgePath({ route, fromSide: held.side, toSide: drop.side }, ...ends);
  return { path, moving, ends };
}
