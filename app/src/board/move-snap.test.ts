import assert from "node:assert/strict";
import test from "node:test";
import type { BoardNode } from "./model.ts";
import { snapMove, snapScene, type SnapMatches, type SnapOptions } from "./move-snap.ts";
import type { Point } from "./geometry.ts";

function box(id: string, x: number, y: number, width = 100, height = 60, extra: Partial<BoardNode> = {}): BoardNode {
  return { id, type: "box", label: id, x, y, width, height, ...extra };
}
const objects = { objects: true, grid: false }, grid = { objects: false, grid: true }, both = { objects: true, grid: true };
const everywhere = { x: -5000, y: -5000, width: 10000, height: 10000 };
function drag(nodes: BoardNode[], ids: string[], raw: Point, options: SnapOptions, zoom = 1, held?: SnapMatches) {
  return snapMove(snapScene(nodes, new Set(ids))!, raw, everywhere, zoom, options, held);
}

test("each axis snaps on its own, and the guide spans both objects at the final position", () => {
  const nodes = [box("a", 0, 0), box("b", 303, 150)];
  const across = drag(nodes, ["b"], { x: -299, y: 37 }, objects);
  assert.deepEqual(across.delta, { x: -303, y: 37 });
  assert.deepEqual(across.guides, [{ axis: "x", at: 0, start: 0, end: 247 }]);
  const corner = drag(nodes, ["b"], { x: -299, y: -148 }, objects);
  assert.deepEqual(corner.delta, { x: -303, y: -150 });
  assert.deepEqual(corner.guides.map(guide => guide.axis), ["x", "y"]);
  assert.deepEqual(drag(nodes, ["b"], { x: -299, y: 37 }, { objects: false, grid: false }).delta, { x: -299, y: 37 });
});

test("centers meet centers and edges meet edges at different sizes", () => {
  const nodes = [box("a", 0, 0, 200), box("b", 0, 100, 60)];
  assert.equal(drag(nodes, ["b"], { x: 73, y: 0 }, objects).delta.x, 70);
  assert.equal(drag(nodes, ["b"], { x: 137, y: 0 }, objects).delta.x, 140);
  // The left edge crossing the other box's center is not an alignment.
  assert.equal(drag(nodes, ["b"], { x: 100, y: 0 }, objects).delta.x, 100);
});

test("catch and release distances are screen pixels at every zoom", () => {
  const nodes = [box("a", 0, 0), box("b", 0, 150, 400)];
  for (const zoom of [0.25, 1, 4]) {
    const from = (pixels: number, held?: SnapMatches) => drag(nodes, ["b"], { x: pixels / zoom, y: 0 }, objects, zoom, held);
    const caught = from(5);
    assert.equal(caught.delta.x, 0);
    assert.equal(from(8).delta.x, 8 / zoom);
    assert.equal(from(8, caught.matches).delta.x, 0);
    assert.equal(from(11, caught.matches).delta.x, 11 / zoom);
  }
});

test("the grid is fixed to the board, yields to objects per axis, and shows no guides", () => {
  const nodes = [box("a", 7, 0), box("b", 303, 153)];
  for (const zoom of [0.15, 1, 4]) {
    const { delta, guides } = drag(nodes, ["b"], { x: -96, y: 34 }, grid, zoom);
    assert.deepEqual([303 + delta.x, 153 + delta.y], [200, 180]);
    assert.deepEqual(guides, []);
  }
  const mixed = drag(nodes, ["b"], { x: -299, y: 34 }, both);
  assert.deepEqual([303 + mixed.delta.x, 153 + mixed.delta.y], [7, 180]);
  assert.deepEqual(mixed.guides.map(guide => guide.axis), ["x"]);
});

test("ties prefer the nearest object along the guide, and off-screen objects don't count", () => {
  const nodes = [box("far", 0, -300), box("near", 0, 0), box("b", 300, 100)];
  assert.equal(drag(nodes, ["b"], { x: -298, y: 5 }, objects).matches?.x?.id, "near");
  const scene = snapScene(nodes, new Set(["b"]))!;
  const view = { x: 0, y: 90, width: 800, height: 400 };
  assert.deepEqual(snapMove(scene, { x: -298, y: 5 }, view, 1, objects).guides, []);
});

test("a selection moves as one box and never snaps to itself or to another section's contents", () => {
  const nodes = [
    box("section", 0, 0, 400, 300, { type: "section" }), box("child", 50, 50, 100, 60, { parentId: "section" }),
    box("b", 600, 400), box("c", 720, 500),
  ];
  const pair = snapScene(nodes, new Set(["b", "c"]))!;
  assert.deepEqual(pair.box, { x: 600, y: 400, width: 220, height: 160 });
  assert.deepEqual(pair.still.map(node => node.id), ["section", "child"]);
  // Beside the section only its frame counts. Inside it, its contents do.
  assert.deepEqual(drag(nodes, ["b"], { x: 0, y: -347 }, objects).guides, []);
  assert.deepEqual(drag(nodes, ["b"], { x: -400, y: -347 }, objects).delta, { x: -400, y: -350 });
  // A moving section carries its child, so neither is a target.
  assert.deepEqual(drag(nodes.slice(0, 2), ["section", "child"], { x: 3, y: 3 }, objects).delta, { x: 3, y: 3 });
});
