import assert from "node:assert/strict";
import test from "node:test";
import type { BoardNode } from "./model.ts";
import { leftBehind, snapMove, snapResize, snapScene, type SnapMatches, type SnapOptions } from "./move-snap.ts";
import { bounds, type Point } from "./geometry.ts";
import { groupBox, linkedScale, scaleMembers } from "./group-resize.ts";
import { corners, keepsProportions, resized, type Corner } from "./resize.ts";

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

function resize(nodes: BoardNode[], id: string, corner: Corner, raw: Point, options: SnapOptions, zoom = 1, held?: SnapMatches) {
  const node = nodes.find(node => node.id === id)!;
  const place = (delta: Point) => bounds({ ...node, ...resized(node, delta, corner) });
  const snap = snapResize({ box: bounds(node), still: leftBehind(nodes, new Set([id])), corner,
    fit: keepsProportions(node) ? "linked" : "free", place }, raw, everywhere, zoom, options, held);
  return { ...snap, box: place(snap.delta) };
}
function scale(nodes: BoardNode[], ids: Set<string>, corner: Corner, raw: Point, options: SnapOptions) {
  const box = groupBox(nodes, ids)!;
  const place = (delta: Point) => {
    const placed = scaleMembers(nodes, ids, box, delta, corner);
    return groupBox(nodes.map(node => ({ ...node, ...placed.get(node.id) })), ids)!;
  };
  const snap = snapResize({ box, still: leftBehind(nodes, ids), corner,
    fit: linkedScale(nodes, ids) ? "linked" : "group", place }, raw, everywhere, 1, options);
  return { ...snap, box: place(snap.delta) };
}
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} is not ${expected}`);

test("every corner snaps its two moving edges and leaves the opposite corner alone", () => {
  for (const corner of corners) {
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    const item = box("item", 0, 0);
    // One target per axis, 4 units beyond where the pointer leaves each edge.
    const nodes = [item, box("side", west ? -154 : 154, 200), box("level", 300, north ? -194 : 94, 100, 100)];
    const raw = { x: west ? -50 : 50, y: north ? -90 : 30 };
    const next = resize(nodes, "item", corner, raw, objects);
    assert.deepEqual(next.box, { x: west ? -54 : 0, y: north ? -94 : 0, width: 154, height: north ? 154 : 94 }, corner);
    assert.deepEqual(next.guides.map(guide => guide.at), [west ? -54 : 154, north ? -94 : 94]);
    assert.deepEqual(resize(nodes, "item", corner, raw, { objects: false, grid: false }).delta, raw);
  }
});

test("a resized edge meets centers too, with the same catch and release at every zoom", () => {
  const nodes = [box("wide", 0, 80, 300), box("item", 0, 0)];
  for (const zoom of [0.25, 1, 4]) {
    const from = (pixels: number, held?: SnapMatches) => resize(nodes, "item", "se", { x: 50 + pixels / zoom, y: 0 }, objects, zoom, held);
    const caught = from(5);
    assert.equal(caught.box.width, 150);
    assert.deepEqual(caught.matches?.x, { id: "wide", source: 2, target: 1 });
    assert.equal(from(8).box.width, 150 + 8 / zoom);
    assert.equal(from(8, caught.matches).box.width, 150);
    assert.equal(from(11, caught.matches).box.width, 150 + 11 / zoom);
  }
});

test("minimum sizes win over a line or a grid step out of reach, and show no guide", () => {
  const nodes = [box("item", 0, 0, 100, 100), box("target", 60, 200, 200)];
  const next = resize(nodes, "item", "se", { x: -400, y: 0 }, objects);
  assert.equal(next.box.width, 64);
  assert.deepEqual(next.guides, []);
  assert.equal(resize(nodes, "item", "se", { x: -400, y: 0 }, both).box.width, 64);
});

test("the grid takes the moving edges, and an object wins its own axis", () => {
  const nodes = [box("item", 7, 3), box("target", 149, 200)];
  const free = resize(nodes, "item", "se", { x: 57, y: 30 }, grid);
  assert.deepEqual([free.box.x, free.box.y, free.box.x + free.box.width, free.box.y + free.box.height], [7, 3, 160, 100]);
  assert.deepEqual(free.guides, []);
  const mixed = resize(nodes, "item", "se", { x: 45, y: 30 }, both);
  assert.deepEqual([mixed.box.x + mixed.box.width, mixed.box.y + mixed.box.height], [149, 100]);
  assert.deepEqual(mixed.guides.map(guide => guide.axis), ["x"]);
});

test("proportional items keep their shape and follow one line", () => {
  const image = { type: "image", assetId: "a".repeat(64) } as const;
  for (const item of [box("item", 0, 0, 200, 100, image), box("item", 0, 0, 200, 100, { ...image, framed: true }),
    box("item", 0, 0, 100, 100, { type: "symbol", symbol: "server" })]) {
    const start = bounds(item), right = start.x + start.width;
    const nodes = [item, box("target", right + 60, 400)];
    const raw = { x: 57, y: 57 * start.height / start.width };
    const next = resize(nodes, "item", "se", raw, objects);
    near(next.box.x + next.box.width, right + 60);
    near(next.box.width / next.box.height, start.width / start.height);
    near(next.box.x, start.x);
    assert.deepEqual(next.guides.map(guide => guide.axis), ["x"]);
    const stepped = resize([item], "item", "se", raw, grid).box;
    near(stepped.width / stepped.height, start.width / start.height);
    const edges = [stepped.x + stepped.width, stepped.y + stepped.height];
    assert.ok(edges.some(edge => Math.abs(edge / 20 - Math.round(edge / 20)) < 1e-6), `${edges} misses the grid`);
  }
});

test("a side that follows its text never claims a line it cannot reach", () => {
  const nodes = [box("item", 0, 0, 100, 40, { type: "text" }), box("target", 154, 65, 100, 60)];
  const next = resize(nodes, "item", "se", { x: 50, y: 22 }, both);
  assert.deepEqual([next.box.width, next.box.height], [154, 40]);
  assert.deepEqual(next.guides.map(guide => guide.axis), ["x"]);
});

test("a scaled group lands its painted edge on the line, whatever its members allow", () => {
  const ids = new Set(["a", "b"]);
  const target = box("target", 460, 500);
  const plain = [box("a", 0, 0), box("b", 300, 200), target];
  const next = scale(plain, ids, "se", { x: 57, y: 0 }, objects);
  assert.deepEqual([next.box.x, next.box.width], [0, 460]);
  assert.deepEqual(next.guides.map(guide => guide.at), [460]);
  // An image keeps its proportions, so its group does too and the edge trails the pointer.
  const mixed = [box("a", 0, 0), box("b", 200, 200, 200, 100, { type: "image", assetId: "a".repeat(64) }), target];
  const trailing = scale(mixed, ids, "se", { x: 93, y: 0 }, objects);
  near(trailing.box.x + trailing.box.width, 460);
  near(trailing.box.height, 345);
  assert.deepEqual(trailing.guides.map(guide => guide.axis), ["x"]);
  const stepped = scale(plain, ids, "nw", { x: -33, y: -47 }, grid);
  [stepped.box.x, stepped.box.y, stepped.box.width, stepped.box.height].forEach((value, i) => near(value, [-40, -40, 440, 300][i]));
});
