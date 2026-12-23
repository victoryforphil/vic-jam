import { anchor, bounds, edgePath, endpointPoint, nearest, nearestSpot, routeHandle, sideSpot, vectors, type EdgeEnd, type Endpoint, type Point } from "./geometry.ts";
import type { BoardEdge, BoardNode, Pin, Side } from "./model.ts";
import { hasSides } from "./shapes.ts";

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
    // Pins dock only near a midpoint from outside. Other lines meet the outline anywhere.
    const gap = pinning ? Math.hypot(port.x - point.x, port.y - point.y) : nearestSpot(node, point).distance;
    if (gap < distance) {
      distance = gap;
      nearby = node;
    }
  }
  return nearby ?? frame ?? surface;
}

/** Where a line snaps along each side. The middle is the ordinary anchor and pulls harder. */
export const sideStops = [0.25, 0.5, 0.75] as const;

/** Whether an end holds to a stop, rather than sitting freely between them. */
export const onStop = (end: Endpoint) => "node" in end && !end.pin && (sideStops as readonly number[]).includes(end.at ?? 0.5);

/** Screen pixels between neighboring stops. Below about 14 they run together, so only the middle is drawn. */
export function stopGap(node: BoardNode, side: Side, zoom: number) {
  const { width, height } = bounds(node);
  return (vectors[side].x ? height : width) / 4 * zoom;
}

/** The place along the outline a line takes. `free` ignores the stops. */
function slide(node: BoardNode, point: Point, zoom: number, free: boolean): { side: Side; at?: number } {
  const { side, at, distance } = nearestSpot(node, point);
  const box = bounds(node);
  // A drop well inside a shape means the shape, not a spot on its edge. It takes the nearest midpoint.
  const deep = node.type !== "section" && distance > Math.min(18 / zoom, Math.min(box.width, box.height) / 4) &&
    Math.abs(point.x - box.x - box.width / 2) < box.width / 2 && Math.abs(point.y - box.y - box.height / 2) < box.height / 2;
  if (deep && !free) return { side: nearest(node, point) };
  const spot = sideSpot(node, side, at);
  const stop = free ? undefined : sideStops.find(value => {
    const p = sideSpot(node, side, value);
    return Math.hypot(p.x - spot.x, p.y - spot.y) * zoom <= Math.min(value === 0.5 ? 12 : 8, stopGap(node, side, zoom) * 0.4);
  });
  const place = stop ?? Math.round(at * 1e4) / 1e4;
  return place === 0.5 ? { side } : { side, at: place };
}

/** Yarn docks within reach of a side's midpoint and pins anywhere else. Other routes dock along a side. */
export function attach(node: BoardNode, point: Point, zoom: number, route: BoardEdge["route"], free = false):
  { side: Side; at?: number; pin?: Pin } {
  if (route !== "yarn" && hasSides(node)) return slide(node, point, zoom, free);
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

export function endpointAt(node: BoardNode | undefined, point: Point, zoom: number, route: BoardEdge["route"], free = false): Endpoint {
  return node ? { node, ...attach(node, point, zoom, route, free) } : { point };
}

/** The manual route a line keeps after its ends change. It resets once it can no longer be adjusted the same way. */
export function keptRoute(edge: BoardEdge, was: [Point, Point], sides: Pick<BoardEdge, "fromSide" | "toSide">, now: [Point, Point]):
  Pick<BoardEdge, "bend" | "bendAt"> {
  const before = routeHandle(edge, ...was), after = routeHandle({ ...edge, ...sides }, ...now);
  return before?.kind === after?.kind && before?.axis === after?.axis ? { bend: edge.bend, bendAt: edge.bendAt } : {};
}

export function connectorPreview(fixed: Endpoint, drop: Endpoint, route: BoardEdge["route"], movingEnd: EdgeEnd = "to",
  held?: { edge: BoardEdge; ends: [Point, Point] }) {
  const [from, to] = movingEnd === "from" ? [drop, fixed] : [fixed, drop];
  const ends: [Point, Point] = [endpointPoint(from), endpointPoint(to)];
  const docked = { fromSide: "side" in from ? from.side : undefined, toSide: "side" in to ? to.side : undefined };
  const path = edgePath({ route, ...docked, ...(held && keptRoute(held.edge, held.ends, docked, ends)) }, ...ends);
  return { path, moving: ends[movingEnd === "from" ? 0 : 1], ends };
}
