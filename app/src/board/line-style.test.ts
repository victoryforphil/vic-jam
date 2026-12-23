import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyBatch, createBoard, validateBoard } from "./model.ts";
import { arrowMarker, arrowMarkerSvg, dashArray, isStyled, lineAttributes, normalizeLine, resolveLine } from "./line-style.ts";
import { exportSvg } from "./svg-export.ts";
import { exportGraph } from "./graph-export.ts";
import { captureCanvasCopy, canvasPasteEdits } from "./canvas-clipboard.ts";

const base = { ...createBoard(), nodes: [
  { id: "a", type: "box", label: "A", x: 0, y: 0, width: 100, height: 60 }, { id: "b", type: "box", label: "B", x: 300, y: 0, width: 100, height: 60 },
] };
const edge = (fields: object = {}) => ({ id: "e", from: "a", fromSide: "right", to: "b", toSide: "left", route: "straight", label: "", ...fields });
const board = (fields?: object) => validateBoard({ ...base, edges: [edge(fields)] });

test("an old connector has no style, and defaults never survive a save", () => {
  const plain = board().edges[0];
  assert.deepEqual(resolveLine(plain), { color: undefined, width: 2, dash: "solid", start: "none", end: "arrow" });
  assert.equal(isStyled(plain), false);
  const explicit = board({ lineWidth: 2, lineStyle: "solid", startMarker: "none", endMarker: "arrow" }).edges[0];
  assert.deepEqual(explicit, plain);
  assert.equal(isStyled(board({ lineStyle: "dashed" }).edges[0]), true);
  assert.equal(isStyled({ ...plain, route: "yarn", color: "#a82f36" }), false, "yarn keeps its own look");
  assert.deepEqual(normalizeLine({ lineWidth: 2, lineStyle: "dotted" }), { lineWidth: undefined, lineStyle: "dotted" });
});

test("style fields validate once for the editor, the file, review links and the agents", () => {
  const styled = board({ color: "#3D6896", lineWidth: 4.5, lineStyle: "dotted", startMarker: "arrow", endMarker: "none" }).edges[0];
  assert.deepEqual([styled.color, styled.lineWidth, styled.lineStyle, styled.startMarker, styled.endMarker],
    ["#3D6896", 4.5, "dotted", "arrow", "none"]);
  for (const fields of [
    { lineWidth: 0.5 }, { lineWidth: 17 }, { lineWidth: NaN }, { lineWidth: "3" }, { lineStyle: "wavy" }, { startMarker: "diamond" },
    { endMarker: 1 }, { color: "red" }, { color: "#abc" },
    { route: "yarn", color: "#a82f36", lineWidth: 3 }, { route: "yarn", color: "#a82f36", lineStyle: "dashed" },
    { route: "yarn", color: "#a82f36", startMarker: "arrow" }, { route: "yarn", color: "#a82f36", endMarker: "none" },
  ]) assert.throws(() => board(fields), /line|marker|color|finite|yarn/i, JSON.stringify(fields));
  // Unknown style names are rejected rather than ignored.
  assert.throws(() => board({ arrowhead: "arrow" }), /Unsupported field/);
});

test("one edit styles a line, undo restores it, and changing route keeps style but drops the adjustment", () => {
  const start = board();
  const styled = applyBatch(start, { baseRevision: 0, edits: [{ type: "updateEdge", id: "e", patch: { color: "#a82f36", lineWidth: 6, lineStyle: "dashed", endMarker: "none", bend: 0.3 } }] });
  assert.equal(styled.edges[0].lineWidth, 6);
  const bent = applyBatch(styled, { baseRevision: 1, edits: [{ type: "updateEdge", id: "e", patch: { route: "bent", bend: undefined, bendAt: 0.2 } }] });
  assert.deepEqual([bent.edges[0].color, bent.edges[0].lineStyle, bent.edges[0].bendAt, bent.edges[0].bend], ["#a82f36", "dashed", 0.2, undefined]);
  assert.throws(() => applyBatch(bent, { baseRevision: 2, edits: [{ type: "updateEdge", id: "e", patch: { route: "yarn" } }] }), /yarn|needs/);
  const yarn = applyBatch(bent, { baseRevision: 2, edits: [{ type: "updateEdge", id: "e", patch: {
    route: "yarn", color: "#a82f36", lineWidth: undefined, lineStyle: undefined, startMarker: undefined, endMarker: undefined, bend: undefined, bendAt: undefined } }] });
  assert.equal(yarn.edges[0].route, "yarn");
  assert.equal(JSON.stringify(yarn.edges[0]).includes("line"), false);
});

test("dashes and arrowheads scale with the stroke and share one definition per look", () => {
  assert.equal(dashArray("solid", 2), undefined);
  assert.equal(dashArray("dashed", 2), "9 6");
  assert.equal(dashArray("dotted", 2), "0 5");
  assert.equal(dashArray("dotted", 8), "0 17");
  const small = arrowMarker("#3d6896", 1), normal = arrowMarker("#3d6896", 2), huge = arrowMarker("#3d6896", 16);
  assert.deepEqual([small.size, normal.size, huge.size], [8, 10, 35]);
  assert.equal(normal.strokeWidth, 2, "the default head matches the original 2-unit arrow");
  assert.ok(Math.abs(huge.strokeWidth * 3.5 - 16) < 0.05, "a head's stroke keeps pace with the line");
  assert.notEqual(arrowMarker("#3d6896", 2, 7).id, normal.id);
  assert.equal(arrowMarker("#3d6896", 2, 7).refX, 15);
  assert.match(arrowMarkerSvg("#3d6896", 2), /orient="auto-start-reverse"/);
});

test("exports draw a styled line with its color, dashes and both markers, and leave an unstyled one alone", async () => {
  const plain = await exportSvg(board());
  assert.match(plain, /<path id="edge-e" d="M 100 30 L 300 30" fill="none" stroke="#414e5b" stroke-width="2" marker-end="url\(#arrow\)"\/>/);
  assert.equal(plain.match(/<marker /g)?.length, 1);
  const curved = await exportSvg(board({ bend: 0.25 }));
  assert.match(curved, /d="M 100 30 Q 200 130 300 30"[^>]*marker-end="url\(#arrow\)"/);
  const svg = await exportSvg(board({ color: "#3d6896", lineWidth: 4, lineStyle: "dotted", startMarker: "arrow" }));
  const id = lineAttributes({ route: "straight", color: "#3d6896", lineWidth: 4 }, "#414e5b").id;
  assert.match(svg, new RegExp(`<path id="edge-e" d="M 100 30 L 300 30" fill="none" stroke="#3d6896" stroke-width="4" stroke-dasharray="0 9" stroke-linecap="round" marker-start="url\\(#${id}\\)" marker-end="url\\(#${id}\\)"/>`));
  assert.equal(svg.match(new RegExp(`<marker id="${id}"`, "g"))?.length, 1);
  const none = await exportSvg(board({ endMarker: "none", lineStyle: "dashed" }));
  assert.doesNotMatch(none, /marker-(start|end)=/);
  assert.match(none, /stroke-dasharray="9 6"/);
});

test("the graph and a copy-paste carry the authored fields, nothing else", () => {
  const styled = board({ route: "bent", bendAt: 0.3, color: "#3d6896", lineWidth: 3, lineStyle: "dashed", startMarker: "arrow", endMarker: "none" });
  const [listed] = JSON.parse(exportGraph(styled)).edges;
  assert.deepEqual(Object.keys(listed).sort(), ["bendAt", "color", "endMarker", "from", "fromSide", "id", "label", "lineStyle", "lineWidth", "route", "startMarker", "to", "toSide"]);
  const [plain] = JSON.parse(exportGraph(board())).edges;
  assert.deepEqual(Object.keys(plain).sort(), ["from", "fromSide", "id", "label", "route", "to", "toSide"]);
  const copy = captureCanvasCopy(styled, new Set(["a", "b", "e"]));
  const pasted = canvasPasteEdits(copy!, { x: 500, y: 500 });
  const connect = pasted.edits.find(edit => edit.type === "connect");
  assert.ok(connect && connect.type === "connect");
  assert.deepEqual([connect.edge.bendAt, connect.edge.color, connect.edge.lineStyle, connect.edge.startMarker, connect.edge.endMarker],
    [0.3, "#3d6896", "dashed", "arrow", "none"]);
});

test("the fixture board with adjusted and styled connectors validates, exports and survives a save and reopen", async () => {
  const fixture = JSON.parse(readFileSync(new URL("../../test/route-board.json", import.meta.url), "utf8"));
  const loaded = validateBoard(fixture);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(loaded))), loaded);
  const byId = new Map(loaded.edges.map(item => [item.id, item]));
  assert.equal(byId.get("e1")?.bend, 0.35);
  assert.equal(byId.get("e3")?.bendAt, 0.3);
  assert.equal(JSON.stringify(byId.get("e4")), JSON.stringify({ id: "e4", from: "e", to: "f", fromSide: "right", toSide: "left", route: "bent", label: "legacy" }));
  const svg = await exportSvg(loaded);
  assert.match(svg, / Q /, "the curved connector draws as a curve");
  assert.equal(svg.match(/<marker /g)?.length, 4, "the original arrow plus one per distinct color and weight");
});

test("plain, reverse, forward and double-ended lines all draw, including between two free points", async () => {
  const free = { ...base, nodes: [], edges: [] };
  const line = (fields: object) => validateBoard({ ...free, edges: [
    { id: "f", from: { x: 0, y: 0 }, to: { x: 200, y: 50 }, route: "straight", label: "", ...fields }] });
  const heads = async (fields: object) => {
    const svg = await exportSvg(line(fields));
    return [/marker-start=/.test(svg), /marker-end=/.test(svg)];
  };
  assert.deepEqual(await heads({ endMarker: "none" }), [false, false], "---");
  assert.deepEqual(await heads({}), [false, true], "--->");
  assert.deepEqual(await heads({ startMarker: "arrow", endMarker: "none" }), [true, false], "<---");
  assert.deepEqual(await heads({ startMarker: "arrow" }), [true, true], "<--->");
  assert.match(await exportSvg(line({ route: "bent", endMarker: "none" })), /id="edge-f" d="M 0 0 H 100 V 50 L 200 50"/);
});
