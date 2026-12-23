import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { canvasPasteEdits, captureCanvasCopy, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { attach, connectorPreview, snapTarget } from "./connectors.ts";
import { anchor, edgeEnds, makeEdge, makeNode, makeShape, nearestSpot, pinnedSpots, sides, sideSpot } from "./geometry.ts";
import { exportGraph, readGraph } from "./graph-export.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardEdge, type BoardNode } from "./model.ts";
import { moveEdits } from "./sections.ts";
import { exportSvg } from "./svg-export.ts";

const box = { ...makeNode("box", { x: 100, y: 100 }, 200, 100), id: "box" };
const wall = { ...makeNode("section", { x: 800, y: 200 }, 400, 400), id: "wall" };
const inner = { ...makeNode("section", { x: 800, y: 200 }, 200, 200), id: "inner", parentId: "wall" };
const link: BoardEdge = { ...makeEdge("box", "right", "inner", "left", "bent"), id: "link", fromAt: 0.25, toAt: 0.8, bendAt: 0.3,
  lineWidth: 4, startMarker: "arrow" };
const board: Board = validateBoard({ ...createBoard("Sides", "sides"), nodes: [box, wall, inner], edges: [link] });
const ends = (b: Board) => edgeEnds(b.edges[0], new Map(b.nodes.map(node => [node.id, node])));
const near = (a: number, b: number, slack = 1e-9) => assert.ok(Math.abs(a - b) <= slack, `${a} is not ${b}`);

test("sides start at the ordinary anchor and stay on the painted outline", () => {
  assert.deepEqual(sideSpot(box, "right", 0.25), { x: 200, y: 75 });
  assert.deepEqual(sideSpot(box, "top", 0.75), { x: 150, y: 50 });
  const outline: [BoardNode, (x: number, y: number) => number][] = [
    [makeNode("ellipse", { x: 0, y: 0 }, 200, 100), (x, y) => (x / 100) ** 2 + (y / 50) ** 2],
    [makeNode("diamond", { x: 0, y: 0 }, 200, 100), (x, y) => Math.abs(x) / 100 + Math.abs(y) / 50],
  ];
  for (const [node, radius] of outline) for (const side of sides) {
    assert.deepEqual(sideSpot(node, side), anchor(node, side));
    for (const at of [0, 0.1, 0.25, 0.4, 0.75, 1]) {
      const p = sideSpot(node, side, at);
      near(radius(p.x, p.y), 1);
      // The closest spot to a place on the outline is that place, whichever side names it.
      near(nearestSpot(node, p).distance, 0, 1e-6);
    }
  }
});

test("artwork without straight sides keeps its own connection points", () => {
  const star = makeShape("star", { x: 0, y: 0 }), server = makeShape("server", { x: 0, y: 0 });
  assert.deepEqual(sideSpot(star, "right", 0.25), anchor(star, "right"));
  assert.deepEqual(attach(star, { x: 48, y: -40 }, 1, "bent"), { side: "right" });
  assert.deepEqual(attach(server, { x: 32, y: -16 }, 1, "bent"), { side: "right", at: 0.25 });
});

test("ends snap to quarters, slide between them, and ignore stops when free", () => {
  assert.deepEqual(attach(box, { x: 201, y: 78 }, 1, "bent"), { side: "right", at: 0.25 });
  assert.deepEqual(attach(box, { x: 199, y: 106 }, 1, "straight"), { side: "right" });
  assert.deepEqual(attach(box, { x: 118, y: 53 }, 1, "straight"), { side: "top", at: 0.59 });
  assert.deepEqual(attach(box, { x: 201, y: 78 }, 1, "bent", true), { side: "right", at: 0.28 });
  // Well inside a shape there is no edge to mean, so the drop takes a midpoint.
  assert.deepEqual(attach(box, { x: 150, y: 90 }, 1, "bent"), { side: "right" });
  // Any place near the outline is a target, not only the midpoints.
  assert.equal(snapTarget([box], undefined, { x: 208, y: 60 }, 1)?.id, "box");
  assert.equal(snapTarget([box], undefined, { x: 208, y: 60 }, 1, true), undefined);
});

test("a hand-placed elbow holds while its end slides, and resets when the end turns a corner", () => {
  const [from, to] = ends(board), held = { edge: board.edges[0], ends: [from, to] as [typeof from, typeof to] };
  const fixed = { node: board.nodes[2], side: "left" as const, at: 0.8 };
  const at = (side: "right" | "top") => connectorPreview(fixed, { node: box, side, at: 0.75 }, "bent", "from", held).path;
  assert.equal(at("right").d, "M 200 125 H 350 V 260 L 700 260");
  assert.equal(at("top").d, "M 150 50 L 150 260 L 700 260");
});

test("positions stay proportional through moves, resizes, nesting, undo and reopening", () => {
  assert.deepEqual(ends(board), [{ x: 200, y: 75 }, { x: 700, y: 260 }]);
  const edited = applyBatch(board, { baseRevision: 0, edits: [
    { type: "updateNode", id: "box", patch: { height: 200 } }, ...moveEdits(board, new Set(["wall", "inner"]), { x: 100, y: 50 })] });
  assert.deepEqual(edited.edges, board.edges);
  assert.deepEqual(ends(edited), [{ x: 200, y: 100 }, { x: 800, y: 310 }]);
  assert.deepEqual(undoBatch(edited, board).edges, board.edges);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(edited))), edited);
});

test("side positions are validated, and the middle is never stored", () => {
  const parse = (patch: object) => validateBoard({ ...board, edges: [{ ...link, ...patch }] }).edges[0];
  assert.equal("fromAt" in parse({ fromAt: 0.5 }), false);
  for (const fromAt of [-0.01, 1.01, NaN, "0.5", null]) assert.throws(() => parse({ fromAt }), /fromAt/);
  assert.throws(() => parse({ from: { x: 0, y: 0 }, fromSide: undefined }), /needs a node/);
  assert.throws(() => parse({ route: "yarn", bendAt: undefined, lineWidth: undefined, startMarker: undefined }), /fromAt needs/);
  const pins = pinnedSpots(link, new Map(board.nodes.map(node => [node.id, node])));
  assert.deepEqual(pins.fromPin, { x: 1, y: 0.25 });
  near(pins.toPin!.y, 0.8);
});

test("copies, SVG and graph exports keep the same places", async () => {
  const all = captureCanvasCopy(board, new Set(["box", "inner", "link"]))!;
  assert.deepEqual([all.edges[0].fromAt, all.edges[0].toAt], [0.25, 0.8]);
  // Another board gets the same line, with its route and style.
  rememberCanvasCopy(all);
  const transfer = readCanvasCopy(all.text, "other")!;
  assert.ok("copy" in transfer);
  const [pasted] = canvasPasteEdits(transfer.copy, { x: 0, y: 0 }).edits.flatMap(edit =>
    edit.type === "connect" ? [edit.edge] : []);
  const { id: _, from: __, to: ___, ...look } = pasted, { id, from, to, ...drawn } = board.edges[0];
  assert.deepEqual(look, drawn);
  // A connector copied without its shapes ends where it was drawn.
  const alone = captureCanvasCopy(board, new Set(["link"]))!.edges[0];
  assert.deepEqual([alone.from, alone.to], ends(board));
  validateBoard({ ...createBoard("Copy", "copy"), edges: [alone] });
  const [edge] = readGraph(board).edges;
  assert.deepEqual([edge.fromAt, edge.toAt], [0.25, 0.8]);
  const schema = JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8"));
  const valid = new Ajv({ strict: false }).compile(schema);
  assert.ok(valid(JSON.parse(exportGraph(board))), JSON.stringify(valid.errors));
  assert.match(await exportSvg(board), /M ?200 75 H/);
});
