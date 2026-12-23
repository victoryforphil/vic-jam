import assert from "node:assert/strict";
import test from "node:test";
import { adjustRoute, anchor, edgePath, makeEdge, makeNode, routeHandle } from "./geometry.ts";
import { applyBatch, createBoard, validateBoard, type BoardEdge } from "./model.ts";
import { bendToward, bowed, bowedAt, canSlide, slideTo } from "./route.ts";

const a = { x: 0, y: 0 }, b = { x: 200, y: 0 };

test("a curve keeps its bow in proportion to the span and its midpoint is where the handle sits", () => {
  const curve = bowed(a, b, 0.25)!;
  assert.deepEqual([curve.x, curve.y], [100, 50]);
  assert.equal(curve.d, "M 0 0 Q 100 100 200 0");
  assert.deepEqual(bowedAt(a, b, 0.25, 0.5), { x: 100, y: 50 });
  const twice = bowed({ x: 0, y: 0 }, { x: 400, y: 0 }, 0.25)!;
  assert.equal(twice.y, 100);
  assert.equal(curve.points.length, 17);
  assert.deepEqual(curve.points[8], { x: 100, y: 50 });
});

test("dragging the handle gives back the bend that put it there, at any handle position", () => {
  for (const t of [0.25, 0.5]) for (const bend of [-0.6, -0.1, 0.3, 1]) {
    const handle = bowedAt(a, b, bend, t);
    assert.ok(Math.abs(bendToward(a, b, handle, t) - bend) < 1e-9);
  }
  assert.equal(bendToward(a, b, { x: 100, y: 5000 }), 1, "the bend is capped");
  assert.equal(bendToward(a, a, { x: 3, y: 4 }), 0);
});

test("coincident ends and a zero bend stay straight, and the arrowhead follows the curve", () => {
  assert.equal(bowed(a, a, 0.5), undefined);
  assert.equal(bowed(a, b, 0), undefined);
  const edge = { route: "straight" as const, bend: 0.5 };
  assert.equal(edgePath({ route: "straight" }, a, b).d, "M 0 0 L 200 0");
  assert.equal(edgePath(edge, a, a).d, "M 0 0 L 0 0");
  // The final tangent runs from the control point to the end, so it points down and to the right here.
  assert.match(edgePath(edge, a, b).d, /Q 100 200 200 0$/);
});

test("an elbow slides between its ports but never within a stub of either", () => {
  assert.equal(slideTo(0, 200, 0.5), 100);
  assert.equal(slideTo(0, 200, 0), 8);
  assert.equal(slideTo(0, 200, 1), 192);
  assert.equal(slideTo(200, 0, 1), 8, "a reversed span counts from its first end");
  assert.equal(canSlide(0, 15), false);
  assert.equal(canSlide(0, 16), true);
  const bent = { route: "bent" as const, fromSide: "right" as const, toSide: "left" as const };
  const auto = edgePath(bent, { x: 0, y: 0 }, { x: 200, y: 100 });
  assert.equal(auto.d, "M 0 0 H 100 V 100 L 200 100");
  const slid = edgePath({ ...bent, bendAt: 0.25 }, { x: 0, y: 0 }, { x: 200, y: 100 });
  assert.equal(slid.d, "M 0 0 H 50 V 100 L 200 100");
  assert.deepEqual([slid.x, slid.y], [50, 50]);
  assert.deepEqual(slid.points, [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 200, y: 100 }]);
  const vertical = { route: "bent" as const, fromSide: "bottom" as const, toSide: "top" as const, bendAt: 0.75 };
  assert.equal(edgePath(vertical, { x: 0, y: 0 }, { x: 100, y: 200 }).d, "M 0 0 V 150 H 100 L 100 200");
  // Too close for a stub on each side: the stored value stays, the line falls back to automatic.
  assert.equal(edgePath({ ...bent, bendAt: 0.9 }, { x: 0, y: 0 }, { x: 10, y: 100 }).d, "M 0 0 H 5 V 100 L 10 100");
});

test("only elbows with a free middle segment get a handle, and a label moves it off its own midpoint", () => {
  const z = { route: "bent" as const, fromSide: "right" as const, toSide: "left" as const };
  assert.deepEqual(routeHandle(z, { x: 0, y: 0 }, { x: 200, y: 100 }), { kind: "slide", axis: "x", t: 0.5, x: 100, y: 50 });
  assert.deepEqual(routeHandle(z, { x: 0, y: 0 }, { x: 200, y: 100 }, true), { kind: "slide", axis: "x", t: 0.25, x: 100, y: 25 });
  assert.equal(routeHandle({ ...z, toSide: "top" }, { x: 0, y: 0 }, { x: 200, y: 100 }), undefined, "an L has two stubs");
  assert.equal(routeHandle({ ...z, toSide: "right" }, { x: 0, y: 0 }, { x: 200, y: 100 }), undefined, "a same-side loop has none");
  assert.equal(routeHandle({ route: "yarn" }, a, b), undefined);
  assert.equal(routeHandle({ route: "straight" }, a, a), undefined);
  assert.equal(routeHandle({ route: "straight" }, a, b)?.kind, "curve");
});

test("a drag lands on the saved adjustment, and a drag back to the automatic route clears it", () => {
  const straight = { route: "straight" as const };
  assert.deepEqual(adjustRoute(straight, a, b, { x: 100, y: 40 }, 1), { bend: 0.2, bendAt: undefined });
  assert.deepEqual(adjustRoute(straight, a, b, { x: 100, y: 3 }, 1), { bend: undefined, bendAt: undefined });
  // The same drag at 400% zoom is three board units from the chord, which is a dozen screen pixels.
  assert.equal(adjustRoute(straight, a, b, { x: 100, y: 3 }, 4)?.bend, 0.015);
  const bent = { route: "bent" as const, fromSide: "right" as const, toSide: "left" as const };
  assert.deepEqual(adjustRoute(bent, a, { x: 200, y: 100 }, { x: 40, y: 80 }, 1), { bend: undefined, bendAt: 0.2 });
  assert.deepEqual(adjustRoute(bent, a, { x: 200, y: 100 }, { x: 102, y: 80 }, 1), { bend: undefined, bendAt: undefined });
  assert.deepEqual(adjustRoute(bent, a, { x: 200, y: 100 }, { x: -50, y: 0 }, 1), { bend: undefined, bendAt: 0.04 });
});

test("an adjustment follows its nodes through a move and keeps both ends docked", () => {
  const from = makeNode("box", { x: 0, y: 0 }, 100, 60), to = makeNode("box", { x: 400, y: 200 }, 100, 60);
  const edge: BoardEdge = { ...makeEdge(from.id, "right", to.id, "left", "bent"), bendAt: 0.25 };
  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [
    { type: "create", node: from }, { type: "create", node: to }, { type: "connect", edge },
    { type: "move", id: to.id, x: 700, y: 300 },
  ] });
  const [saved] = board.edges;
  assert.equal(saved.bendAt, 0.25);
  const ends = [anchor(board.nodes[0], "right"), anchor(board.nodes[1], "left")] as const;
  const path = edgePath(saved, ...ends);
  // A quarter of the way across 650 units of span, measured from the first port.
  assert.deepEqual(path.points[1], { x: ends[0].x + 0.25 * (ends[1].x - ends[0].x), y: ends[0].y });
  assert.deepEqual([path.points[0], path.points[3]], ends);
});

test("route fields are checked, normalized and kept to the routes they fit", () => {
  const base = { ...createBoard(), nodes: [
    { id: "a", type: "box", label: "", x: 0, y: 0, width: 10, height: 10 }, { id: "b", type: "box", label: "", x: 90, y: 0, width: 10, height: 10 },
  ] };
  const edge = (fields: object) => ({ ...base, edges: [{ id: "e", from: "a", fromSide: "right", to: "b", toSide: "left", label: "", ...fields }] });
  assert.equal(validateBoard(edge({ route: "straight", bend: 0.4 })).edges[0].bend, 0.4);
  assert.equal(validateBoard(edge({ route: "bent", bendAt: 0.3 })).edges[0].bendAt, 0.3);
  assert.equal("bend" in validateBoard(edge({ route: "straight", bend: 0 })).edges[0], false, "zero is the straight line");
  assert.equal("bendAt" in validateBoard(edge({ route: "bent", bendAt: 0.5 })).edges[0], false, "halfway is the automatic route");
  for (const fields of [
    { route: "straight", bend: 1.5 }, { route: "straight", bend: NaN }, { route: "straight", bend: "0.2" },
    { route: "bent", bendAt: -0.1 }, { route: "bent", bendAt: 2 }, { route: "bent", bendAt: Infinity },
    { route: "bent", bend: 0.2 }, { route: "straight", bendAt: 0.2 }, { route: "yarn", bend: 0.2, color: "#a82f36" },
    { route: "yarn", bendAt: 0.2 },
  ]) assert.throws(() => validateBoard(edge(fields)), /bend|finite|number/i, JSON.stringify(fields));
});
