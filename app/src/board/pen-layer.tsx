import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Point } from "./geometry";
import { pathData, type PathPoint } from "./paths";
import "./pen.css";

type Part = "anchor" | "in" | "out";
const mirror = (a: Point, p: Point) => ({ x: 2 * a.x - p.x, y: 2 * a.y - p.y });
const shift = (p: Point | undefined, d: Point) => p && { x: p.x + d.x, y: p.y + d.y };

/** Hold Shift for 45 degree steps. */
function snapped(from: Point | undefined, to: Point, on: boolean) {
  if (!on || !from) return to;
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * Math.PI / 4;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

/** Draws a new path, or edits the points of an existing one. The board changes only through finish. */
export function PenLayer({ cam, toBoard, draft, initial, closed = false, panning, finish, leave }: {
  cam: Point & { zoom: number };
  toBoard: (event: PointerEvent) => Point;
  draft: { points: PathPoint[]; setPoints: (points: PathPoint[]) => void };
  initial?: PathPoint[];
  closed?: boolean;
  panning: boolean;
  finish: (points: PathPoint[], closed: boolean) => void;
  leave: () => void;
}) {
  const editing = !!initial;
  const [edited, setEdited] = useState<PathPoint[]>(initial ?? []);
  const points = editing ? edited : draft.points;
  const setPoints = editing ? setEdited : draft.setPoints;
  const [cursor, setCursor] = useState<Point>();
  const [chosen, choose] = useState(-1);
  const drag = useRef<{ index: number; part: Part; from: Point; moved?: boolean; closing?: boolean }>(undefined);
  // What a cancelled press goes back to, and what a tap that adds no point does once the finger lifts.
  const before = useRef(points);
  const tap = useRef<() => void>(undefined);
  const screen = (p: Point) => ({ x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom });
  const near = (a: Point | undefined, b: Point) => !!a && Math.hypot(a.x - b.x, a.y - b.y) * cam.zoom <= 9;
  const change = (index: number, next: PathPoint) => setPoints(points.map((point, i) => i === index ? next : point));
  const closing = !editing && points.length > 1 && !!cursor && near(points[0], cursor);

  useEffect(() => {
    function down(event: KeyboardEvent) {
      const target = event.target;
      if (event.isComposing || event.defaultPrevented || !(target instanceof Element)) return;
      const onBoard = target.matches(".canvas, .canvas .shape, .canvas .hit");
      if (!onBoard && !(event.key === "Escape" && target.closest(".tools, .compact-tools"))) return;
      const mod = event.ctrlKey || event.metaKey;
      const undo = mod && !event.shiftKey && event.key.toLowerCase() === "z";
      const back = event.key === "Backspace" || event.key === "Delete";
      const done = !mod && !event.shiftKey && event.key === "Enter";
      if (editing) {
        if (event.key === "Escape" || done) leave();
        else if (back) {
          if (chosen >= 0 && points.length > 2) finish(points.filter((_, i) => i !== chosen), closed);
        } else return;
      } else if (!points.length) return;
      else if (event.key === "Escape") {
        setPoints([]);
        drag.current = undefined;
      } else if (undo || back) setPoints(points.slice(0, -1));
      else if (done) points.length > 1 ? finish(points, false) : leave();
      else return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener("keydown", down, true);
    return () => window.removeEventListener("keydown", down, true);
  });

  function press(event: PointerEvent<SVGSVGElement>) {
    if (event.button || panning) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget.closest(".canvas") as HTMLElement | null)?.focus({ preventScroll: true });
    const at = toBoard(event);
    const act = (run: () => void) => { if (event.pointerType === "touch") tap.current = run; else run(); };
    before.current = points;
    tap.current = undefined;
    if (editing) {
      const [index, part] = ((event.target as Element).getAttribute("data-point") ?? "").split(" ");
      if (!part) return act(leave);
      choose(+index);
      drag.current = { index: +index, part: part as Part, from: at };
    } else if (points.length > 1 && near(points[0], at)) drag.current = { index: 0, part: "in", from: at, closing: true };
    else if (points.length > 1 && near(points.at(-1), at)) return act(() => finish(points, false));
    else {
      const point = snapped(points.at(-1), at, event.shiftKey);
      setPoints([...points, point]);
      drag.current = { index: points.length, part: "out", from: at };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    const at = toBoard(event), held = drag.current;
    setCursor(snapped(held ? undefined : points.at(-1), at, event.shiftKey));
    if (!held) return;
    if (!held.moved && Math.hypot(at.x - held.from.x, at.y - held.from.y) * cam.zoom < 4) return;
    held.moved = true;
    const point = points[held.index];
    if (held.part === "anchor") {
      const to = initial![held.index], by = { x: at.x - held.from.x, y: at.y - held.from.y };
      change(held.index, { x: to.x + by.x, y: to.y + by.y, in: shift(to.in, by), out: shift(to.out, by) });
      return;
    }
    const handle = snapped(point, at, event.shiftKey);
    // A closing drag pulls the curve that arrives at the first point, as it does everywhere else.
    if (held.closing) change(0, { ...point, in: mirror(point, handle) });
    else {
      const other = held.part === "in" ? "out" : "in";
      change(held.index, { ...point, [held.part]: handle, ...(!event.altKey && (!editing || point[other]) && { [other]: mirror(point, handle) }) });
    }
  }

  function release() {
    const held = drag.current;
    drag.current = undefined;
    const run = tap.current;
    tap.current = undefined;
    if (run) run();
    else if (held?.closing) finish(points, true);
    else if (editing && held?.moved) finish(points, closed);
  }

  function cancel() {
    if (drag.current) setPoints(before.current);
    drag.current = undefined;
    tap.current = undefined;
  }

  // Double-click an anchor to switch between a corner and a smooth point.
  function smooth(index: number) {
    const { x, y, in: a, out: b } = points[index];
    let next: PathPoint = { x, y };
    if (!a && !b) {
      const before = points[index - 1] ?? (closed ? points.at(-1)! : points[index]);
      const after = points[index + 1] ?? (closed ? points[0] : points[index]);
      const by = { x: (after.x - before.x) / 4, y: (after.y - before.y) / 4 };
      next = { x, y, in: { x: x - by.x, y: y - by.y }, out: { x: x + by.x, y: y + by.y } };
    }
    finish(points.map((point, i) => i === index ? next : point), closed);
  }

  const drawn = points.map(point => ({ ...screen(point), in: point.in && screen(point.in), out: point.out && screen(point.out) }));
  const tail = drawn.at(-1);
  return (
    <svg className="pen-layer" data-editing={editing || undefined} data-panning={panning || undefined}
      onPointerDown={press} onPointerMove={move} onPointerUp={release}
      onPointerCancel={cancel}
      onDoubleClick={event => event.stopPropagation()}>
      <path className="pen-line" d={pathData(drawn, closed)} />
      {!editing && tail && cursor && !drag.current && (
        <path className="pen-next" d={pathData([tail, closing ? drawn[0] : screen(cursor)])} />
      )}
      {drawn.map((point, i) => (editing || i === drawn.length - 1 || drag.current?.index === i) && (["in", "out"] as const).map(part => {
        const handle = point[part];
        return handle && <g key={i + part}>
          <line x1={point.x} y1={point.y} x2={handle.x} y2={handle.y} />
          <circle className="pen-hit" cx={handle.x} cy={handle.y} r="11" data-point={`${i} ${part}`} />
          <circle className="pen-handle" cx={handle.x} cy={handle.y} r="4" />
        </g>;
      }))}
      {drawn.map((point, i) => <g key={i}>
        <circle className="pen-hit" cx={point.x} cy={point.y} r="11" data-point={`${i} anchor`} onDoubleClick={editing ? () => smooth(i) : undefined} />
        <rect className="pen-anchor" data-on={i === chosen || (closing && i === 0) || undefined} x={point.x - 4} y={point.y - 4} width="8" height="8" rx="1.5" />
      </g>)}
    </svg>
  );
}
