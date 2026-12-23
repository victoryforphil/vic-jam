import assert from "node:assert/strict";
import { test } from "node:test";
import { pinchCamera, wheelZooms, zoomCamera } from "./canvas-gestures.ts";

const wheel = (timeStamp: number, deltaY: number, extra = {}) =>
  ({ timeStamp, deltaY, deltaX: 0, deltaMode: 0, ctrlKey: false, metaKey: false, ...extra });

test("one run of wheel events keeps the choice its first event made", () => {
  const swipe = [12, 45, 88, 121, 96, 60, 30, 8];
  for (const deltaX of [0, 3]) {
    const zooms = wheelZooms();
    assert.deepEqual(swipe.map((y, i) => zooms(wheel(i * 16, y, { deltaX }))), swipe.map(() => false));
  }
  const zooms = wheelZooms();
  assert.equal(zooms(wheel(0, 120)), true);
  assert.equal(zooms(wheel(100, 40)), true, "a slowing mouse wheel still zooms");
  assert.equal(zooms(wheel(400, 12)), false, "a pause starts a new run");
  assert.equal(zooms(wheel(416, 90, { ctrlKey: true })), true, "pinch and Control zoom at once");
  assert.equal(zooms(wheel(432, 90)), false, "and the swipe goes back to panning");
  assert.equal(zooms(wheel(900, 3, { deltaMode: 1 })), true, "a wheel that counts lines is a mouse");
});

test("a pinch zooms around its middle, pans with it and stops at the limits", () => {
  const cam = { x: 10, y: 20, zoom: 1 };
  assert.deepEqual(pinchCamera(cam, [{ x: 100, y: 100 }, { x: 200, y: 100 }], [{ x: 50, y: 100 }, { x: 250, y: 100 }]),
    { zoom: 2, x: -130, y: -60 });
  assert.deepEqual(pinchCamera(cam, [{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 30, y: 40 }, { x: 130, y: 40 }]),
    { zoom: 1, x: 40, y: 60 });
  assert.equal(zoomCamera(cam, 100, { x: 0, y: 0 }).zoom, 4);
  assert.equal(zoomCamera(cam, 0.001, { x: 0, y: 0 }).zoom, 0.15);
  assert.equal(zoomCamera({ ...cam, zoom: 0.08 }, 1, { x: 0, y: 0 }).zoom, 0.08, "a fitted board does not jump");
});
