import { anchor, bounds, edgePath, endpointPoint, nearest, sides, type EdgeEnd, type Endpoint, type Point } from "./geometry.ts";
import type { BoardEdge, BoardNode, Pin, Side } from "./model.ts";

// A direct hit beats another shape's snap halo. Break ties in paint order.
// Sections come after shapes. Connectors reach them anywhere along the border, never through the fill.
// Pins can also land on a section's open surface, behind anything else within reach.
export function snapTarget(nodes: BoardNode[], fixed: string | undefined, point: Point, zoom: number, pinning = false) {
  let nearby: BoardNode | undefined, frame: BoardNode | undefined, surface: BoardNode | undefined;
  const reach = 12 / zoom;
  let distance = reach, border = reach;
  const smaller = (a: BoardNode, b?: BoardNode) => !b || a.width * a.height < b.width * b.height;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    // Connectors attach to the shape, never to its movable label.
    if (node.id === fixed || node.labelFor) continue;
    const box = bounds(node);
    const w = box.width / 2, h = box.height / 2;
    const x = Math.abs(point.x - box.x - w), y = Math.abs(point.y - box.y - h);
    if (x > w + reach || y > h + reach) continue;
    const inside = node.type === "diamond" ? x / w + y / h <= 1
      : node.type === "ellipse" ? (x / w) ** 2 + (y / h) ** 2 <= 1
      : x <= w && y <= h;
    if (inside && node.type !== "section") return node;
    if (node.type === "section" && !pinning) {
      // Leave most of a small or zoomed-out section's fill open.
      const gap = inside ? Math.min(w - x, h - y) : Math.max(x - w, y - h);
      if (inside && gap > Math.min(w, h) / 3) continue;
      if (gap < border || (gap === border && smaller(node, frame))) {
        border = gap;
        frame = node;
      }
      continue;
    }
    if (inside && pinning && smaller(node, surface)) surface = node;
    const port = anchor(node, nearest(node, point));
    const gap = Math.hypot(port.x - point.x, port.y - point.y);
    if (gap < distance) {
      distance = gap;
      nearby = node;
    }
  }
  return nearby ?? frame ?? surface;
}

/** The border closest to a point. On a long frame that is often not the side with the closest midpoint. */
function borderSide({ x, y, width, height }: BoardNode, point: Point): Side {
  const gaps: Record<Side, number> = { left: Math.abs(point.x - x), right: Math.abs(point.x - x - width),
    top: Math.abs(point.y - y), bottom: Math.abs(point.y - y - height) };
  return sides.reduce((a, b) => gaps[b] < gaps[a] ? b : a);
}

/** Yarn docks within reach of a side's midpoint and pins anywhere else. Other routes always dock. */
export function attach(node: BoardNode, point: Point, zoom: number, route: BoardEdge["route"]): { side: Side; pin?: Pin } {
  const side = nearest(node, point);
  if (route !== "yarn") return { side: node.type === "section" ? borderSide(node, point) : side };
  const port = anchor(node, side);
  const box = bounds(node);
  const reach = Math.min(14 / zoom, Math.min(box.width, box.height) * 0.22);
  const x = (point.x - box.x) / box.width, y = (point.y - box.y) / box.height;
  const outside = Math.min(x, y) < 0 || Math.max(x, y) > 1;
  if (outside || Math.hypot(port.x - point.x, port.y - point.y) <= reach) return { side };
  return { side, pin: { x, y } };
}

export function endpointAt(node: BoardNode | undefined, point: Point, zoom: number, route: BoardEdge["route"]): Endpoint {
  return node ? { node, ...attach(node, point, zoom, route) } : { point };
}

export function connectorPreview(fixed: Endpoint, drop: Endpoint, route: BoardEdge["route"], movingEnd: EdgeEnd = "to") {
  const [from, to] = movingEnd === "from" ? [drop, fixed] : [fixed, drop];
  const ends: [Point, Point] = [endpointPoint(from), endpointPoint(to)];
  const path = edgePath({ route, fromSide: "side" in from ? from.side : undefined, toSide: "side" in to ? to.side : undefined }, ...ends);
  return { path, moving: ends[movingEnd === "from" ? 0 : 1], ends };
}
