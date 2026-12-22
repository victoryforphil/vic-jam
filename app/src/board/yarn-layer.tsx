import { memo, useLayoutEffect, useRef, type PointerEvent } from "react";
import type { Point } from "./geometry";
import { curveData, hang, pinDiscs, along, threadColor, yarnStrokes, type Curve } from "./yarn";
import { pull, still, swingOn, swung, type Swing } from "./yarn-swing";
import "./yarn.css";

export interface Thread {
  id: string;
  ends: [Point, Point];
  color?: string;
  selected?: boolean;
  /** The end in hand, if one is being dragged. */
  held?: 0 | 1;
}

/** The thread being drawn has no ID of its own yet. Board IDs are never blank. */
export const drawing = "";

const Strokes = memo(function Strokes({ id, ax, ay, bx, by, color }: {
  id: string; ax: number; ay: number; bx: number; by: number; color: string;
}) {
  const strokes = yarnStrokes(hang({ x: ax, y: ay }, { x: bx, y: by }), color);
  return <g data-yarn-art={id}>{strokes.map((stroke, i) => <path key={i} {...stroke} />)}</g>;
});

const Pushpin = memo(function Pushpin({ color }: { color: string }) {
  const [shadow, ...head] = pinDiscs(color);
  return <>
    <circle {...shadow} className="pin-shadow" />
    <g className="pin-head">{head.map((disc, i) => <circle key={i} {...disc} />)}</g>
  </>;
});

/**
 * Yarn lies over the shapes it is pinned to. React renders every thread at rest. While ends move,
 * one shared frame loop swings the affected paths in place, then stops. It never touches the board.
 */
export function YarnLayer({ threads, moves, zoom, onGrab }: {
  threads: Thread[];
  moves: boolean;
  zoom: number;
  onGrab?: (event: PointerEvent, id: string, end: 0 | 1) => void;
}) {
  const layer = useRef<SVGSVGElement>(null);
  const resting = useRef(new Map<string, Curve>());
  const swings = useRef(new Map<string, Swing>());
  const frame = useRef(0);

  function draw(id: string, swing?: Swing) {
    const world = layer.current?.parentElement;
    const rest = resting.current.get(id);
    if (!world || !rest) return;
    const curve = swing ? swung(rest, swing) : rest;
    const line = curveData(curve);
    const name = CSS.escape(id);
    const art = world.querySelector(`[data-yarn-art="${name}"]`);
    if (art) yarnStrokes(curve, "#000000").forEach((stroke, i) => art.children[i].setAttribute("d", stroke.d));
    // The hit area, highlight and label ride along with the thread.
    world.querySelectorAll<HTMLElement | SVGElement>(`[data-yarn="${name}"]`).forEach(item => {
      if (item instanceof SVGPathElement) return item.setAttribute("d", line);
      const middle = along(curve, 0.5), home = along(rest, 0.5);
      item.style.translate = swing ? `${middle.x - home.x}px ${middle.y - home.y}px` : "";
    });
  }

  function run() {
    let previous = performance.now();
    function step(now: number) {
      frame.current = 0;
      for (const [id, swing] of swings.current) {
        const moving = swingOn(swing, resting.current.get(id)!, Math.max(0, now - previous) / 1000);
        if (!moving) swings.current.delete(id);
        draw(id, moving ? swing : undefined);
      }
      previous = now;
      if (swings.current.size) frame.current = requestAnimationFrame(step);
    }
    frame.current = requestAnimationFrame(step);
  }

  useLayoutEffect(() => {
    const before = resting.current;
    const next = new Map(threads.map(({ id, ends }) => [id, hang(...ends)]));
    resting.current = next;
    for (const id of swings.current.keys()) {
      if (next.has(id)) continue;
      // A finished drawing hands its swing to the thread it became.
      const heir = id === drawing && threads.find(thread => !before.has(thread.id));
      if (heir) {
        before.set(heir.id, before.get(id)!);
        swings.current.set(heir.id, swings.current.get(id)!);
      }
      swings.current.delete(id);
    }
    if (!moves) {
      const settled = [...swings.current.keys()];
      swings.current.clear();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      settled.forEach(id => draw(id));
      return;
    }
    for (const [id, rest] of next) {
      const last = before.get(id);
      if (!last || last === rest || curveData(last) === curveData(rest)) continue;
      const swing = swings.current.get(id) ?? still();
      pull(swing, last, rest);
      swings.current.set(id, swing);
    }
    // React may have just rewritten these paths at rest. Restore the swing before paint.
    swings.current.forEach((swing, id) => draw(id, swing));
    if (swings.current.size && !frame.current) run();
  });

  useLayoutEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);

  return (
    <svg ref={layer} className="wires yarns" width="1" height="1">
      {threads.map(({ id, ends: [a, b], color }) => (
        <Strokes key={id} id={id} ax={a.x} ay={a.y} bx={b.x} by={b.y} color={threadColor(color)} />
      ))}
      {/* Every pin sits above every thread, so a crossing strand never hides one. */}
      {threads.map(({ id, ends, color, selected, held }) => (
        <g key={id} data-item={id || undefined}>
          {([0, 1] as const).map(end => (
            <g key={end} className="yarn-pin" data-held={held === end || undefined}
              transform={`translate(${ends[end].x} ${ends[end].y})`}
              onPointerDown={onGrab && (event => onGrab(event, id, end))}>
              {selected && <circle r={7.4 + 4 / zoom} className="pin-ring" />}
              <Pushpin color={threadColor(color)} />
              {onGrab && <circle r={Math.max(9, 11 / zoom)} className="pin-hit" />}
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
