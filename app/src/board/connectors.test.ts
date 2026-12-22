import assert from "node:assert/strict";
import test from "node:test";
import { snapTarget } from "./connectors.ts";
import { makeNode } from "./geometry.ts";

test("snap to the top painted shape, not a transparent corner or another shape's halo", () => {
  const base = makeNode("box", { x: 0, y: 0 });
  for (const type of ["diamond", "ellipse"] as const) {
    const front = makeNode(type, { x: 0, y: 0 });
    const nodes = [base, front];
    assert.equal(snapTarget(nodes, "other", { x: 0, y: 0 }, 1), front);
    assert.equal(snapTarget(nodes, "other", { x: 75, y: 40 }, 1), base);
    assert.equal(snapTarget(nodes, front.id, { x: 0, y: 0 }, 1), base);
  }
  const neighbor = makeNode("box", { x: 170, y: 0 });
  assert.equal(snapTarget([base, neighbor], "other", { x: 83, y: 0 }, 1), base);
});

test("snap distance stays in screen pixels and excludes the stationary endpoint", () => {
  const node = makeNode("box", { x: 0, y: 0 });
  for (const zoom of [0.25, 1, 4]) {
    assert.equal(snapTarget([node], "other", { x: 84 + 10 / zoom, y: 0 }, zoom), node);
    assert.equal(snapTarget([node], "other", { x: 84 + 14 / zoom, y: 0 }, zoom), undefined);
    assert.equal(snapTarget([node], node.id, { x: 84, y: 0 }, zoom), undefined);
  }
});
