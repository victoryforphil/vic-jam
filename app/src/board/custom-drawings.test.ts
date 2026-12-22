import assert from "node:assert/strict";
import test from "node:test";
import { captureDrawing, drawingKey, drawingSources } from "./custom-drawings.ts";
import { makeNode, makeShape } from "./geometry.ts";
import { readGraph } from "./graph-export.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { parseBoardText, serializeBoardText } from "./portable-file.ts";
import { placementEdits } from "./sections.ts";
import { exportSvg } from "./svg-export.ts";

const run = (board: Board, ...edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const reopen = (board: unknown) => parseBoardText(serializeBoardText(board), validateBoard);
const pen: BoardNode = { ...makeNode("path", { x: 75, y: 80 }, 50, 40), id: "pen", fill: "#c9e5ff", stroke: "#8f354b",
  path: { closed: true, points: [{ x: 0, y: 1, out: { x: 0, y: -0.5 } }, { x: 1, y: 0 }, { x: 1, y: 1 }] } };
const box = { ...makeShape("box", { x: 150, y: 100 }), id: "source-box", label: "A & B < C" };
const instance = (drawingId: string, x: number): BoardNode => ({ ...makeNode("drawing", { x, y: 100 }), drawingId });

test("captures a path or one vector group; saved instances link to an independent snapshot after rename and Open", async () => {
  assert.deepEqual(drawingSources([pen, box], new Set([pen.id])), [pen]);
  assert.deepEqual(drawingSources([pen, box], new Set([pen.id, box.id])), []);
  const group = [pen, box].map(node => ({ ...node, groupId: "group" }));
  const sources = drawingSources(group, new Set([pen.id, box.id]));
  assert.deepEqual(sources, group);
  const drawing = captureDrawing(sources, "Sketch");
  assert.match(drawing.svg, /<path d="M[^"<>]+C[^"<>]+Z" fill="#c9e5ff" stroke="#8f354b"/);
  assert.match(drawing.svg, /A &amp; B &lt; C/);
  const source = validateBoard({ ...createBoard(), nodes: group });
  const saved = run(source, { type: "saveDrawing", drawing });
  assert.deepEqual(saved.nodes, source.nodes);
  assert.equal(saved.shapePicker, undefined, "saving is not placing");
  const a = instance(drawing.id, 300), b = instance(drawing.id, 500);
  const placed = run(saved, ...placementEdits(saved, a), ...placementEdits(saved, b));
  const edited = run(placed, { type: "renameDrawing", id: drawing.id, name: "Renamed sketch" }, { type: "delete", id: pen.id });
  const opened = reopen(edited);
  assert.deepEqual(opened, edited);
  assert.deepEqual(opened.nodes.filter(node => node.drawingId).map(node => node.drawingId), [drawing.id, drawing.id]);
  assert.deepEqual(opened.customDrawings?.map(({ id, name, svg }) => [id, name, svg]), [[drawing.id, "Renamed sketch", drawing.svg]]);
  assert.ok(readGraph(opened).nodes.some(node => node.drawingId === drawing.id && node.drawingName === "Renamed sketch"));
  const svg = await exportSvg(opened);
  assert.equal(svg.match(/stroke="#8f354b"/g)?.length, 2);
});

test("one board-scoped recent order follows creation only; favorites toggle and round trip independently", () => {
  const drawing = captureDrawing([pen], "Mark"), key = drawingKey(drawing.id);
  let board = run(createBoard(), { type: "saveDrawing", drawing }, { type: "toggleShapeFave", key }, { type: "toggleShapeFave", key: "ellipse" });
  assert.deepEqual(board.shapePicker, { recents: [], faves: [key, "ellipse"] });
  for (const node of [makeShape("ellipse", { x: 0, y: 0 }), instance(drawing.id, 200), makeShape("server", { x: 500, y: 0 }), instance(drawing.id, 700)]) {
    board = run(board, ...placementEdits(board, node));
  }
  assert.deepEqual(board.shapePicker?.recents, [key, "server", "ellipse"]);
  const added = run(board, ...placementEdits(board, makeShape("ellipse", { x: 0, y: 0 })));
  assert.deepEqual(added.shapePicker?.recents, ["ellipse", key, "server"]);
  assert.deepEqual(undoBatch(added, board).shapePicker, board.shapePicker);
  const renamed = run(added, { type: "renameDrawing", id: drawing.id, name: "Mark II" }, { type: "toggleShapeFave", key });
  assert.deepEqual(reopen(renamed).shapePicker, { recents: ["ellipse", key, "server"], faves: ["ellipse"] });
  const separate = reopen(createBoard());
  assert.equal(separate.shapePicker, undefined);
  assert.equal(separate.customDrawings, undefined);
  assert.throws(() => run(separate, { type: "create", node: instance(drawing.id, 0) }), /missing custom drawing/i);
});

test("Open rejects noncanonical SVG and invalid geometry or references without changing the valid snapshot", () => {
  const drawing = captureDrawing([pen], "Mark");
  const board = run(createBoard(), { type: "saveDrawing", drawing });
  for (const markup of ["<script/>", '<g onclick=""/>', '<image href="https://example.invalid/image.svg"/>', '<foreignObject/>']) {
    const svg = drawing.svg.replace("</svg>", `${markup}</svg>`);
    assert.throws(() => reopen({ ...board, customDrawings: [{ ...drawing, svg }] }), /safe generated drawing/);
  }
  const part = drawing.parts[0];
  for (const invalid of [{ ...part, width: -1 }, { ...part, x: Infinity }, { ...part, fill: "url(https://example.invalid/a)" },
    { ...part, path: { points: [{ x: 0, y: 0 }, { x: 1e20, y: 1 }] } }]) {
    assert.throws(() => validateBoard({ ...board, customDrawings: [{ ...drawing, parts: [invalid] }] }), /customDrawings/);
  }
  assert.throws(() => reopen({ ...board, customDrawings: [drawing, drawing] }), /duplicate custom drawing/i);
  assert.throws(() => reopen({ ...board, shapePicker: { recents: ["box", "box"], faves: [] } }), /shapePicker.recents/);
  assert.deepEqual(reopen(board), board);
});
