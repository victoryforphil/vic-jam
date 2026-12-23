import { sides, sideSpot, type Point } from "./geometry";
import { sideStops, stopGap } from "./connectors";
import type { BoardEdge, BoardNode } from "./model";
import { hasSides } from "./shapes";

/** The places a line snaps to around one shape. Shown only while a connector end is aimed at it. */
export function SideStops({ node, zoom, route }: { node: BoardNode; zoom: number; route: BoardEdge["route"] }) {
  return sides.flatMap(side => sideStops.map(at => {
    const middle = at === 0.5;
    if (!middle && (route === "yarn" || !hasSides(node) || stopGap(node, side, zoom) < 14)) return null;
    const { x, y } = sideSpot(node, side, at);
    return <circle key={side + at} className={middle ? "end" : "end side-stop"} cx={x} cy={y} r={(middle ? 5 : 3.5) / zoom} />;
  }));
}

/** Where the line will attach. The halo means it holds to a stop. */
export function SpotMark({ x, y, zoom, held }: Point & { zoom: number; held: boolean }) {
  return <>
    {held && <circle className="snap-halo" cx={x} cy={y} r={12 / zoom} />}
    <circle className="snap" cx={x} cy={y} r={6 / zoom} />
  </>;
}
