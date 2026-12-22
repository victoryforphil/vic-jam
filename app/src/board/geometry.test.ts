import assert from "node:assert/strict";
import test from "node:test";
import { adjacentCenter, anchor, edgePath, makeNode, makeEdge, nearest, sides } from "./geometry.ts";
import { applyBatch, createBoard } from "./model.ts";

test("handles stay centered after a resize and reconnect to the nearest side", () => {
  const node = makeNode("box", { x: 30, y: 40 }, 120, 50);
  assert.deepEqual(anchor(node, "right", 2), { x: 92, y: 40 });
  for (const side of sides) {
    const resized = { ...node, width: 240, height: 80 };
    assert.equal(nearest(resized, anchor(resized, side, 4)), side);
  }
});

test("extensions keep their direction and clear multiple crowded rows or columns in any paint order", () => {
  const source = makeNode("box", { x: 0, y: 0 }, 120, 60);
  const section = makeNode("section", { x: 0, y: 0 }, 1000, 800);
  for (const side of sides) {
    const horizontal = side === "right" || side === "left";
    const axis = horizontal ? "y" : "x";
    const first = anchor(source, side, 96 + (horizontal ? 60 : 30));
    assert.deepEqual(adjacentCenter([source, section], source, side), first);
    const near = makeNode("box", first, 180, 180);
    const far = makeNode("box", { ...first, [axis]: 200 }, 180, 180);
    const next = adjacentCenter([source, far, near], source, side);
    assert.deepEqual(next, adjacentCenter([source, near, far], source, side));
    assert.equal(next[horizontal ? "x" : "y"], first[horizontal ? "x" : "y"]);
    assert.ok(next[axis] - (horizontal ? 30 : 60) > far[axis] + 180);
  }
});

test("a same-side reconnect keeps the bend and label outside both nodes", () => {
  const from = makeNode("box", { x: 0, y: 0 });
  const to = makeNode("box", { x: 100, y: 200 });
  const edge = makeEdge(from.id, "right", to.id, "right", "bent");
  const path = edgePath(edge, anchor(from, "right"), anchor(to, "right"));
  assert.ok(path.x > to.x + to.width);
  assert.equal(path.y, 100);
  assert.equal(path.d, `M 84 0 H ${path.x} V 200 L 184 200`);
});

test("the connected shape and its labeled path survive a move and disappear together on delete", () => {
  const source = makeNode("box", { x: 0, y: 0 });
  const target = makeNode("diamond", { x: 300, y: 0 });
  const edge = makeEdge(source.id, "right", target.id, "left", "bent");
  const board = applyBatch(createBoard(), {
    baseRevision: 0,
    edits: [
      { type: "create", node: source },
      { type: "create", node: target },
      { type: "connect", edge },
      { type: "label", id: edge.id, label: "HTTPS" },
      { type: "move", id: target.id, x: 360, y: 72 },
    ],
  });
  const path = edgePath(board.edges[0], anchor(board.nodes[0], "right"), anchor(board.nodes[1], "left"));
  assert.deepEqual(path, { d: "M 84 0 H 222 V 120 L 360 120", x: 222, y: 60,
    points: [{ x: 84, y: 0 }, { x: 222, y: 0 }, { x: 222, y: 120 }, { x: 360, y: 120 }] });
  assert.equal(board.edges[0].label, "HTTPS");
  assert.equal(
    applyBatch(board, { baseRevision: 1, edits: [{ type: "delete", id: target.id }] }).edges.length,
    0,
  );
});
