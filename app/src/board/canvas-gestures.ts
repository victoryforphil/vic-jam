import type { Point } from "./geometry";

export type Camera = Point & { zoom: number };

const minZoom = 0.15, maxZoom = 4;

/** Zooms by a factor and keeps the board point under `from` under `to`. */
export function zoomCamera(cam: Camera, factor: number, from: Point, to = from): Camera {
  // Fitting a large board can go below the usual limit. Moving from there must not jump back to it.
  const zoom = Math.min(maxZoom, Math.max(Math.min(minZoom, cam.zoom), cam.zoom * factor));
  const scale = zoom / cam.zoom;
  return { zoom, x: to.x - (from.x - cam.x) * scale, y: to.y - (from.y - cam.y) * scale };
}

type Pair = [Point, Point];
const middle = ([a, b]: Pair) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const spread = ([a, b]: Pair) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));

/** Follows two fingers: their distance zooms and their middle pans. */
export function pinchCamera(cam: Camera, before: Pair, after: Pair): Camera {
  return zoomCamera(cam, spread(after) / spread(before), middle(before), middle(after));
}

type Wheel = Pick<WheelEvent, "ctrlKey" | "metaKey" | "deltaMode" | "deltaX" | "deltaY" | "timeStamp">;
/** A pause this long, in milliseconds, ends one run of wheel events. */
const wheelPause = 200;

/**
 * Tells whether a wheel event zooms. Pinch, Control and Command always do.
 * Otherwise the first event of a run decides for the whole run: a mouse notch starts large and
 * a trackpad swipe starts small, but a fast swipe grows as large as a notch on the way.
 */
export function wheelZooms() {
  let zooms: boolean | undefined, last = -Infinity;
  return (event: Wheel) => {
    if (event.timeStamp - last > wheelPause) zooms = undefined;
    last = event.timeStamp;
    if (event.ctrlKey || event.metaKey) return true;
    return zooms ??= !!event.deltaMode || (!event.deltaX && Math.abs(event.deltaY) >= 80);
  };
}

/**
 * Two fingers on the canvas move the camera with any tool. The second finger cancels what the first one
 * started, and no finger acts again until all of them lift. Returns a function that stops listening.
 */
export function trackPinch(canvas: HTMLElement, sink: { start: () => void; move: (before: Pair, after: Pair) => void }) {
  const fingers = new Map<number, Point>();
  let first: { id: number; target: Element } | undefined;
  let pinching = false, relaying = false;
  const pair = () => [...fingers.values()].slice(0, 2) as Pair;
  const at = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const listeners = new AbortController();
  // The window sees these before any tool, panel or handle does.
  const options = { capture: true, signal: listeners.signal };

  window.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return;
    // The browser names a finger primary only when no other finger is down, so anything left over was lost.
    if (event.isPrimary) {
      fingers.clear();
      pinching = false;
    }
    if (!(event.target instanceof Element) || !canvas.contains(event.target)) return;
    fingers.set(event.pointerId, at(event));
    if (fingers.size === 1 && !pinching) {
      first = { id: event.pointerId, target: event.target };
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (pinching) return;
    pinching = true;
    sink.start();
    relaying = true;
    (first!.target.isConnected ? first!.target : canvas).dispatchEvent(
      new PointerEvent("pointercancel", { bubbles: true, pointerId: first!.id, pointerType: "touch" }));
    relaying = false;
  }, options);

  window.addEventListener("pointermove", event => {
    if (!fingers.has(event.pointerId)) return;
    const before = pair();
    fingers.set(event.pointerId, at(event));
    if (!pinching) return;
    event.stopPropagation();
    if (fingers.size > 1) sink.move(before, pair());
  }, options);

  function lift(event: PointerEvent) {
    if (relaying || !fingers.delete(event.pointerId) || !pinching) return;
    event.stopPropagation();
    pinching = fingers.size > 0;
  }
  window.addEventListener("pointerup", lift, options);
  window.addEventListener("pointercancel", lift, options);
  // Text that scrolls under one finger must not also scroll under a pinch.
  canvas.addEventListener("touchstart", event => { if (pinching) event.preventDefault(); },
    { ...options, passive: false });
  return () => listeners.abort();
}
