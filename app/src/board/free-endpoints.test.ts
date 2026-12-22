import assert from "node:assert/strict";
import test from "node:test";
import { createBoardFiles } from "./files.ts";
import { edgeEnds, edgePath } from "./geometry.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardEdge, type BoardNode } from "./model.ts";
import { sectionBounds } from "./sections.ts";
import { exportSvg } from "./svg-export.ts";

const frame: BoardNode = { id: "frame", type: "section", label: "Diagram", x: -50, y: -50, width: 400, height: 240 };
const box: BoardNode = { id: "box", type: "box", label: "Target", parentId: frame.id, x: 100, y: 50, width: 80, height: 80 };
const free: BoardEdge = { id: "free", from: { x: -20, y: 10 }, to: { x: 45, y: 32 }, route: "straight", label: "" };
const incoming: BoardEdge = { id: "in", from: { x: 20, y: 170 }, to: box.id, toSide: "left", route: "yarn",
  toPin: { x: 0.25, y: 0.75 }, label: "" };
const outgoing: BoardEdge = { id: "out", from: box.id, fromSide: "right", to: { x: 300, y: 40 }, route: "straight", label: "" };
const legacy: BoardEdge = { id: "legacy", from: box.id, fromSide: "top", to: frame.id, toSide: "top", route: "bent", label: "" };
const original: Board = { ...createBoard("Connectors"), nodes: [frame, box], edges: [legacy] };
const resolve = (b: Board, edge: BoardEdge) => edgeEnds(edge, new Map(b.nodes.map(node => [node.id, node])));
const connect = (b: Board, edge: BoardEdge) => applyBatch(b, { baseRevision: b.revision, edits: [{ type: "connect", edge }] });

test("real free ends round-trip with legacy edges and use a single undo revision", async () => {
  const first = connect(original, free);
  assert.deepEqual(undoBatch(first, original).edges, [legacy]);
  const board = connect(connect(first, incoming), outgoing);
  const files = createBoardFiles(validateBoard, { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const reopened = await files.open(new File([files.serialize(board)], "Connectors.vicjam.json"));
  assert.deepEqual(reopened, board);
  assert.deepEqual(reopened.nodes, original.nodes);
  assert.deepEqual(resolve(reopened, free), [free.from, free.to]);
  assert.deepEqual(resolve(reopened, incoming), [incoming.from, { x: 120, y: 110 }]);
  assert.deepEqual(resolve(reopened, outgoing), [{ x: 180, y: 90 }, outgoing.to]);

  const changed = applyBatch(reopened, { baseRevision: reopened.revision, edits: [
    { type: "updateNode", id: box.id, patch: { x: 110, y: 70, width: 120, height: 100 } },
  ] });
  assert.deepEqual(resolve(changed, incoming), [incoming.from, { x: 140, y: 145 }]);
  assert.deepEqual(resolve(changed, outgoing), [{ x: 230, y: 120 }, outgoing.to]);
  assert.deepEqual(applyBatch(changed, { baseRevision: changed.revision, edits: [{ type: "delete", id: box.id }] }).edges, [free]);
});

test("free endpoints reject non-finite coordinates, side and pin metadata, and dangling node IDs", () => {
  const read = (patch: object) => validateBoard({ ...original, edges: [{ ...incoming, ...patch }] });
  assert.throws(() => read({ from: { x: Infinity, y: 0 } }), /must be finite/);
  assert.throws(() => read({ fromSide: "left" }), /needs a node/);
  assert.throws(() => read({ fromPin: { x: 0.5, y: 0.5 } }), /needs a node/);
  assert.throws(() => read({ toSide: undefined }), /toSide/);
  assert.throws(() => read({ to: "missing" }), /missing endpoint/);
});

test("SVG and PNG source retain internal free ends and omit crossing edges", async () => {
  const crossing: BoardEdge = { ...outgoing, id: "crossing", to: { x: 500, y: 40 } };
  const board = { ...original, edges: [free, incoming, outgoing, crossing] };
  const svg = await exportSvg(board, frame.id);
  assert.match(svg, /id="edge-free" d="M -20 10 L 45 32"/);
  assert.match(svg, /id="edge-out" d="M 180 90 L 300 40"/);
  assert.match(svg, /id="pins-in".*translate\(20 170\).*translate\(120 110\)/);
  assert.doesNotMatch(svg, /edge-crossing/);
  assert.match(await exportSvg(board), /id="edge-crossing"/);
  const lineOnly = { ...board, nodes: [], edges: [free] };
  assert.deepEqual(sectionBounds(lineOnly), { x: -20, y: 10, width: 65, height: 22 });
  assert.match(await exportSvg(lineOnly), /id="edge-free"/);
  assert.equal(edgePath({ ...free, route: "bent" }, ...resolve(lineOnly, free)).d, "M -20 10 H 12.5 V 32 L 45 32");
});
