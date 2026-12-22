import type { Point } from "./geometry";
import type { SnapGuide } from "./move-snap";
import "./snap.css";

/** Drawn in screen pixels, so guides stay one pixel wide at every zoom. */
export function SnapGuides({ guides, cam }: { guides: SnapGuide[]; cam: Point & { zoom: number } }) {
  return (
    <svg className="snap-guides" aria-hidden="true">
      {guides.map(({ axis, at, start, end }) => {
        const place = (along: number) => axis === "x"
          ? [cam.x + at * cam.zoom, cam.y + along * cam.zoom] : [cam.x + along * cam.zoom, cam.y + at * cam.zoom];
        const [x1, y1] = place(start), [x2, y2] = place(end);
        return <g key={axis} data-axis={axis}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          <path d={`M${x1 - 3} ${y1 - 3}l6 6m0 -6l-6 6M${x2 - 3} ${y2 - 3}l6 6m0 -6l-6 6`} />
        </g>;
      })}
    </svg>
  );
}
