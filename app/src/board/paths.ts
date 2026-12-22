import type { BoardNode } from "./model.ts";

type Point = { x: number; y: number };
/** An anchor and its optional Bézier handles, all in one coordinate space. */
export type PathPoint = Point & { in?: Point; out?: Point };
/** Saved points are fractions of the node's box, so moving and resizing need no path edits. */
export type VectorPath = { points: PathPoint[]; closed?: true };

function mapped(points: PathPoint[], change: (point: Point) => Point): PathPoint[] {
  return points.map(point => ({ ...change(point), ...(point.in && { in: change(point.in) }), ...(point.out && { out: change(point.out) }) }));
}

function segments(points: PathPoint[], closed?: boolean) {
  return points.slice(1).map((to, i) => [points[i], to]).concat(closed ? [[points.at(-1)!, points[0]]] : []);
}

export function pathData(points: PathPoint[], closed?: boolean) {
  if (!points.length) return "";
  return `M${points[0].x} ${points[0].y}` + segments(points, closed).map(([a, b]) => {
    const c = a.out ?? a, d = b.in ?? b;
    return a.out || b.in ? `C${c.x} ${c.y} ${d.x} ${d.y} ${b.x} ${b.y}` : `L${b.x} ${b.y}`;
  }).join("") + (closed ? "Z" : "");
}

/** The tight box around the drawn curve, not its handles. */
function extent(points: PathPoint[], closed?: boolean) {
  function range(axis: "x" | "y") {
    const values = points.map(point => point[axis]);
    for (const [a, b] of segments(points, closed)) {
      const p = [a, a.out ?? a, b.in ?? b, b].map(point => point[axis]);
      const u = p[1] - p[0], v = p[2] - p[1], w = p[3] - p[2];
      const qa = u - 2 * v + w, qb = 2 * (v - u), root = Math.sqrt(qb * qb - 4 * qa * u);
      for (const t of Math.abs(qa) < 1e-9 ? [-u / qb] : [(-qb + root) / (2 * qa), (-qb - root) / (2 * qa)]) {
        const s = 1 - t;
        if (t > 0 && t < 1) values.push(s * s * s * p[0] + 3 * s * s * t * p[1] + 3 * s * t * t * p[2] + t * t * t * p[3]);
      }
    }
    return [Math.min(...values), Math.max(...values)];
  }
  const [left, right] = range("x"), [top, bottom] = range("y");
  // A straight line still needs a box with some size.
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

export function pathShape(points: PathPoint[], closed?: boolean) {
  const box = extent(points, closed);
  const path: VectorPath = {
    points: mapped(points, point => ({ x: (point.x - box.x) / box.width, y: (point.y - box.y) / box.height })),
    ...(closed && { closed: true as const }),
  };
  return { box, path };
}

export function pathPoints({ x, y, width, height, path }: Pick<BoardNode, "x" | "y" | "width" | "height" | "path">) {
  return mapped(path!.points, point => ({ x: x + point.x * width, y: y + point.y * height }));
}

export const pathMarkup = (node: BoardNode) => pathData(pathPoints(node), node.path!.closed);
