import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { attach, connectorPreview, snapTarget } from "./connectors.ts";
import { edgeEnds, edgePath, makeEdge, makeNode } from "./geometry.ts";
import { exportGraph, readGraph } from "./graph-export.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardEdge } from "./model.ts";
import { exportSvg } from "./svg-export.ts";
import { sectionBounds } from "./sections.ts";
import { along, curveData, hang, pinDiscs, threadColor, yarnRed, yarnStrokes, yarnSvg } from "./yarn.ts";
import { pull, still, swingOn, swung } from "./yarn-swing.ts";

const photo = { ...makeNode("box", { x: 100, y: 100 }, 200, 100), id: "photo" };
const note = { ...makeNode("ellipse", { x: 600, y: 180 }, 160, 120), id: "note" };
const thread: BoardEdge = { ...makeEdge("photo", "right", "note", "left", "yarn"), id: "thread",
  color: "#2f6fb3", fromPin: { x: 0.25, y: 0.1 } };
const board: Board = validateBoard({ ...createBoard("Case", "case"), nodes: [photo, note], edges: [thread] });

const flat = (...thread: Parameters<typeof yarnSvg>) => Object.values(yarnSvg(...thread)).join("");
const nodeMap = (nodes: Board["nodes"]) => new Map(nodes.map(node => [node.id, node]));

test("free pins keep their relative place through moves, resizes, undo and a JSON round trip", () => {
  const ends = (b: Board) => edgeEnds(b.edges[0], nodeMap(b.nodes));
  assert.deepEqual(ends(board), [{ x: 50, y: 60 }, { x: 520, y: 180 }]);
  const edited = applyBatch(board, { baseRevision: 0, edits: [
    { type: "move", id: "photo", x: 40, y: 70 },
    { type: "updateNode", id: "photo", patch: { width: 400, height: 300 } },
  ] });
  assert.deepEqual(edited.edges, board.edges);
  assert.deepEqual(ends(edited)[0], { x: 140, y: 100 });
  assert.deepEqual(undoBatch(edited, board).edges, board.edges);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(edited))), edited);
});

test("yarn fields are validated, and never linger on ordinary arrows", () => {
  const parse = (patch: object) => validateBoard({ ...board, edges: [{ ...thread, ...patch }] });
  for (const color of ["red", "#fff", "#12345g", "url(#x)", '#123456"', 7]) assert.throws(() => parse({ color }), /color/);
  for (const fromPin of [null, [], {}, { x: 0.5 }, { x: -0.01, y: 0 }, { x: 0, y: 1.01 }, { x: NaN, y: 0 }, { x: 0, y: 0, z: 0 }]) {
    assert.throws(() => parse({ fromPin }), /fromPin/);
  }
  for (const route of ["straight", "bent"]) assert.throws(() => parse({ route }), /needs the yarn route/);
  const plain = applyBatch(board, { baseRevision: 0, edits: [{ type: "updateEdge", id: "thread",
    patch: { route: "bent", color: undefined, fromPin: undefined, toPin: undefined } }] }).edges[0];
  assert.deepEqual(Object.keys(plain), ["id", "from", "to", "fromSide", "toSide", "route", "label"]);
  assert.throws(() => parse({ pinned: true }), /Unsupported field/);
});

test("yarn docks near a port and pins to any other painted surface", () => {
  assert.deepEqual(attach(photo, { x: 195, y: 104 }, 1, "yarn"), { side: "right" });
  assert.deepEqual(attach(photo, { x: 205, y: 100 }, 1, "yarn"), { side: "right" });
  assert.deepEqual(attach(photo, { x: 150, y: 125 }, 1, "yarn"), { side: "bottom", pin: { x: 0.75, y: 0.75 } });
  // Docking never swallows a small or zoomed-out shape.
  assert.ok(attach(photo, { x: 100, y: 100 }, 0.15, "yarn").pin);
  assert.deepEqual(attach(photo, { x: 150, y: 125 }, 1, "bent"), { side: "bottom" });

  const wall = { ...makeNode("section", { x: 300, y: 150 }, 1000, 700), id: "wall" };
  const inner = { ...makeNode("section", { x: 350, y: 150 }, 700, 400), id: "inner" };
  const nodes = [wall, inner, photo, note];
  const open = { x: 400, y: 200 };
  assert.equal(snapTarget(nodes, "", open, 1, true), inner);
  assert.equal(snapTarget(nodes, "inner", open, 1, true), wall);
  assert.equal(snapTarget(nodes, "", open, 1), undefined);
  assert.equal(snapTarget(nodes, "", { x: 100, y: 100 }, 1, true), photo);
  // The clear corner of an ellipse belongs to whatever is behind it.
  assert.equal(snapTarget(nodes, "", { x: 523, y: 123 }, 1, true), inner);
});

test("dragging either pin leaves the other end where it is", () => {
  const free = { x: 300, y: 300 };
  const start = connectorPreview({ node: note, side: "left" }, { point: free }, "yarn", "from");
  assert.deepEqual(start.ends, [free, { x: 520, y: 180 }]);
  const end = connectorPreview({ node: photo, side: "right", pin: thread.fromPin }, { point: free }, "yarn");
  assert.deepEqual(end.ends, [{ x: 50, y: 60 }, free]);
});

test("resting yarn sags with its span and stays sensible when short, plumb or stacked", () => {
  const sag = (dx: number, dy = 0) => along(hang({ x: 0, y: 0 }, { x: dx, y: dy }), 0.5).y - dy / 2;
  assert.ok(sag(20) < 4 && sag(300) > 30 && sag(300) < 50 && sag(5000) <= 110.01);
  assert.equal(sag(300), sag(-300));
  const plumb = hang({ x: 0, y: 0 }, { x: 0, y: 900 });
  assert.ok(plumb.every(p => p.y >= 0 && p.y <= 900));
  assert.ok(along(plumb, 0.5).x > 5);
  const spot = { x: 5, y: 5 };
  assert.equal(curveData(hang(spot, spot)), "M 5 5 C 5 5 5 5 5 5");
  for (const far of [spot, { x: 1e12, y: -1e12 }]) assert.doesNotMatch(flat(spot, far), /NaN|undefined|Infinity/);
  assert.ok(flat(spot, { x: 1e12, y: 0 }).length < 100_000);
  assert.ok(edgePath(thread, { x: 0, y: 0 }, { x: 300, y: 0 }).y > 30);
});

test("the swing lags, stays bounded, and comes exactly to rest", () => {
  const before = hang({ x: 0, y: 0 }, { x: 400, y: 0 }), after = hang({ x: 60, y: 0 }, { x: 400, y: 0 });
  const swing = still();
  pull(swing, before, after);
  assert.ok(swing.offset[0].x < -30 && swing.offset[1].x < -10);
  let crossed = false, seconds = 0;
  while (swingOn(swing, after, 1 / 60)) {
    crossed ||= swing.offset[0].x > 1;
    seconds += 1 / 60;
    assert.ok(seconds < 4, "settles");
  }
  assert.ok(crossed && seconds > 0.6);
  assert.deepEqual(swung(after, swing), after);
  // Thrash the ends, with stalled frames in between.
  for (let i = 0; i < 400; i++) {
    const sign = i % 2 ? 1 : -1;
    pull(swing, hang({ x: 0, y: 0 }, { x: 9000 * sign, y: 0 }), hang({ x: 0, y: 0 }, { x: -9000 * sign, y: 5000 }));
    swingOn(swing, after, i % 7 ? 1 / 60 : 30);
    for (const { x, y } of swing.offset) assert.ok(Math.hypot(x, y) < 200);
  }
});

test("exports are static, deterministic and carry only checked values", () => {
  const ends = edgeEnds(thread, nodeMap(board.nodes));
  const svg = flat(...ends, thread.color);
  assert.equal(svg, flat(...ends, thread.color));
  assert.match(svg, /stroke="#2f6fb3"/);
  assert.match(svg, /translate\(50 60\).*translate\(520 180\)/);
  assert.doesNotMatch(svg, /animate|script|href|style|class|transition/);
  assert.equal(threadColor('"><script>'), yarnRed);
  assert.equal(threadColor(), yarnRed);
  assert.equal(yarnStrokes(hang(...ends), yarnRed).length + pinDiscs(yarnRed).length * 2, (flat(...ends).match(/<(path|circle)/g) ?? []).length);

  const valid = new Ajv().compile<ReturnType<typeof readGraph>>(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  const graph: ReturnType<typeof readGraph> = JSON.parse(exportGraph(board));
  assert.equal(valid(graph), true, JSON.stringify(valid.errors));
  assert.deepEqual(graph.edges[0], { id: "thread", from: "photo", to: "note", fromSide: "right", toSide: "left",
    route: "yarn", color: "#2f6fb3", fromPin: { x: 0.25, y: 0.1 }, label: "" });
  const red = readGraph({ ...board, edges: [{ ...thread, color: undefined }] });
  assert.equal(red.edges[0].color, yarnRed);
  const { color, ...bare } = graph.edges[0];
  assert.equal(valid({ ...graph, edges: [bare] }), false);
  assert.equal(valid({ ...graph, edges: [{ ...graph.edges[0], route: "bent" }] }), false);
  const plain = readGraph({ ...board, edges: [{ ...makeEdge("photo", "right", "note", "left", "bent"), id: "plain" }] });
  assert.deepEqual(Object.keys(plain.edges[0]), ["id", "from", "to", "fromSide", "toSide", "route", "label"]);
});

test("section bounds hold the sag and pin heads of internal yarn", () => {
  const wall = { ...makeNode("section", { x: 300, y: 100 }, 700, 200), id: "wall" };
  const nodes = [wall, { ...photo, parentId: "wall" }, { ...note, y: 60, parentId: "wall" }];
  const pinned = { ...thread, fromPin: { x: 0.5, y: 1 }, toSide: "bottom" as const };
  const { y, height } = sectionBounds({ ...board, nodes, edges: [pinned] }, "wall");
  const [a, b] = edgeEnds(pinned, nodeMap(nodes));
  assert.ok(y + height > along(hang(a, b), 0.5).y);
  assert.ok(y + height > 200);
});

test("pins on a framed photo reach the mat and stay put on the card", () => {
  const card = { ...photo, type: "image" as const, assetId: "a".repeat(64), framed: true as const };
  const mat = { x: 100, y: 47 };
  assert.equal(snapTarget([card], "", mat, 1, true), card);
  const { pin, side } = attach(card, { x: 150, y: 47 }, 1, "yarn");
  assert.ok(pin && pin.y > 0 && pin.y < 0.1);
  assert.deepEqual(edgeEnds({ ...thread, fromSide: side, fromPin: pin }, nodeMap([card, note]))[0], { x: 150, y: 47 });
});

test("SVG export draws resting yarn over shapes, with pins above every thread", async () => {
  const plain = { ...makeEdge("photo", "right", "note", "left", "straight"), id: "plain" };
  const svg = await exportSvg({ ...board, edges: [thread, { ...thread, id: "red", color: undefined }, plain] });
  const order = ["edge-plain", "node-photo", "node-note", "edge-thread", "edge-red", "pins-thread", "pins-red"].map(id => svg.indexOf(`id="${id}"`));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
  assert.match(svg, /id="edge-thread">.*stroke="#2f6fb3"/);
  assert.match(svg, new RegExp(`id="edge-red">.*stroke="${yarnRed}"`));
  assert.match(svg, /id="pins-thread"><g transform="translate\(50 60\)">.*translate\(520 180\)/);
  assert.equal(svg.match(/marker-end/g)?.length, 1);
  assert.equal(svg, await exportSvg({ ...board, edges: [thread, { ...thread, id: "red", color: undefined }, plain] }));
});
