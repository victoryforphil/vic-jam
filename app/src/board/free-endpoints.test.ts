import assert from "node:assert/strict";
import test from "node:test";
import { createBoardFiles } from "./files.ts";
import { edgeEnds, edgePath, type Point } from "./geometry.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardEdge, type BoardNode } from "./model.ts";
import { captureCanvasCopy } from "./canvas-clipboard.ts";
import { readGraph } from "./graph-export.ts";
import { carriedLines, moveEdits, movingNodes, sectionBounds } from "./sections.ts";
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

const nudge = (b: Board, ids: string[], delta = { x: 100, y: 10 }) =>
  applyBatch(b, { baseRevision: b.revision, edits: moveEdits(b, movingNodes(b, new Set(ids)), delta) });
const ends = (b: Board) => Object.fromEntries(b.edges.map(edge => [edge.id, [edge.from, edge.to]]));
const by = ({ x, y }: { x: number; y: number }) => ({ x: x + 100, y: y + 10 });
/** From a shape outside the section to a free end inside it, and from a free end inside to one outside. */
const pointing: BoardEdge = { id: "pointing", from: "far", fromSide: "left", to: { x: 200, y: 160 }, route: "straight", label: "" };
const leaving: BoardEdge = { id: "leaving", from: { x: 0, y: 0 }, to: { x: 500, y: 0 }, route: "straight", label: "" };
const far: BoardNode = { ...box, id: "far", parentId: undefined, x: 600 };
const diagram = validateBoard({ ...original, nodes: [frame, box, far], edges: [free, incoming, outgoing, pointing, leaving] });

test("a selected line takes its own free ends, and an attached end stays with its shape", () => {
  assert.deepEqual(ends(nudge(diagram, ["free"])), { ...ends(diagram), free: [by(free.from as Point), by(free.to as Point)] });
  const moved = nudge(diagram, ["in"]);
  assert.deepEqual(ends(moved), { ...ends(diagram), in: [by(incoming.from as Point), "box"] });
  assert.deepEqual(moved.nodes, diagram.nodes);
  assert.deepEqual(undoBatch(moved, diagram).edges, diagram.edges);
  assert.equal(movingNodes(original, new Set(["legacy"])).size, 0, "a line attached at both ends has nothing to move");
  // Everything selected moves once, even an end that its section would also take.
  const all = nudge(diagram, [...diagram.nodes, ...diagram.edges].map(item => item.id));
  for (const [i, edge] of all.edges.entries()) for (const end of ["from", "to"] as const) {
    const was = diagram.edges[i][end];
    assert.deepEqual(edge[end], typeof was === "string" ? was : by(was));
  }
});

test("move, copy, delete and export agree on the lines inside a section", async () => {
  const inside = ["free", "in", "out"];
  const moved = nudge(diagram, [frame.id]);
  assert.deepEqual(ends(moved), {
    free: [by(free.from as Point), by(free.to as Point)], in: [by(incoming.from as Point), "box"], out: ["box", by(outgoing.to as Point)],
    // An end inside the frame goes with it, as an attached end goes with its shape. The other end stays.
    pointing: ["far", by(pointing.to as Point)], leaving: [by(leaving.from as Point), leaving.to],
  });
  assert.deepEqual(undoBatch(moved, diagram).edges, diagram.edges);
  assert.deepEqual(captureCanvasCopy(diagram, new Set([frame.id]))!.edges.map(edge => edge.id), inside);
  const svg = await exportSvg(diagram, frame.id);
  assert.deepEqual(diagram.edges.filter(edge => svg.includes(`"edge-${edge.id}"`) || svg.includes(`"pins-${edge.id}"`)).map(edge => edge.id), inside);
  // The graph also lists a line that crosses the frame, for context.
  assert.equal(readGraph(diagram, frame.id).edges.length, diagram.edges.length);
  const deleted = applyBatch(diagram, { baseRevision: diagram.revision, edits: [{ type: "delete", id: frame.id, withContents: true }] });
  assert.deepEqual(deleted.nodes.map(node => node.id), ["far"]);
  assert.deepEqual(deleted.edges.map(edge => edge.id), ["pointing", "leaving"]);
  assert.deepEqual(undoBatch(deleted, diagram).edges, diagram.edges);
  const opened = applyBatch(diagram, { baseRevision: diagram.revision, edits: [{ type: "delete", id: frame.id }] });
  assert.equal(opened.edges.length, diagram.edges.length, "Delete Section Only keeps the lines");
});

test("a whole group takes the lines on its members or inside its bounds", () => {
  const pair = [{ ...box, parentId: undefined, groupId: "g" }, { ...far, x: 300, groupId: "g" }];
  const across: BoardEdge = { ...free, id: "across", from: { x: 190, y: 60 }, to: { x: 280, y: 120 } };
  const dangling: BoardEdge = { ...outgoing, id: "dangling", to: { x: 250, y: 90 } };
  const grouped: Board = { ...original, nodes: pair, edges: [across, dangling, { ...free, id: "outside" }, { ...leaving, id: "through" }] };
  const both = new Set(pair.map(node => node.id));
  assert.deepEqual([...carriedLines(grouped, both)], ["across", "dangling"]);
  assert.deepEqual(ends(nudge(grouped, [...both])), { ...ends(grouped),
    across: [by(across.from as Point), by(across.to as Point)], dangling: ["box", by(dangling.to as Point)] });
  assert.deepEqual(captureCanvasCopy(grouped, both)!.edges.map(edge => edge.id), ["across", "dangling"]);
  assert.equal(carriedLines(grouped, new Set(["box"])).size, 0, "one member alone leaves them");
});
