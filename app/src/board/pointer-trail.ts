import type { Point } from "./model.ts";
import { trailLimit } from "./presence.ts";

export const samplePause = 110;
/** A pointer left alone this long stops being shown to others. */
export const pointerRest = 60_000;

/** Samples the pointer in board coordinates between beats. */
export function pointerTrail(now = Date.now) {
  let points: { at: Point; time: number }[] = [], sampled = 0;
  return {
    move({ x, y }: Point) {
      const at = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
      const time = now();
      // The newest point always wins, so a beat ends exactly where the pointer is.
      if (time - sampled >= samplePause || !points.length) { points.push({ at, time }); sampled = time; }
      else points[points.length - 1] = { at, time };
      if (points.length > trailLimit + 1) points.shift();
    },
    leave() { points = []; },
    /** The pointer, and the way it took since the last call. */
    take() {
      const last = points.at(-1);
      if (!last || now() - last.time > pointerRest) { points = []; return { cursor: null, trail: [] }; }
      const trail = points.slice(0, -1).map(({ at }) => at);
      points = [last];
      return { cursor: last.at, trail };
    },
  };
}
