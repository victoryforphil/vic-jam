import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { captureCanvasCopy, canvasPasteEdits, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { exportGraph } from "./graph-export.ts";
import { cleanPatch, collapsePatch, stylePatch, viewPatch } from "./item-view.ts";
import { applyBatch, collapsedHeight, createBoard, undoBatch, validateBoard, type Board, type BoardNode } from "./model.ts";
import { parseBoardText, serializeBoardText } from "./portable-file.ts";
import { corners, resized } from "./resize.ts";
import { exportSvg } from "./svg-export.ts";
import { applyTableAction, blankCells, maxCellLength, type TableStyle } from "./table.ts";
import { fitTable, isBand, tableMinColumn, textWidth, wrapText } from "./table-layout.ts";

const cells = [
  ["Stage", "What happens", "Hours"],
  ["Capture", "Sensors stream to the edge recorder, which keeps ten minutes of history in case the link drops", "2"],
  ["Review", "An engineer marks the interesting ranges <b>by hand</b>\nand leaves a note", "14"],
  ["Publish", "See https://secret.example/a/very/long/path/that/wraps?token=abc", "1"],
];
const sheet: BoardNode = { id: "t", type: "table", x: 100, y: 80, width: 520, height: 260, label: "", cells, header: true };
const code: BoardNode = { id: "c", type: "code", x: 0, y: 400, width: 440, height: 280, label: "Loader", source: "one\ntwo\nthree", language: "plain" };
const boardOf = (...nodes: BoardNode[]) => validateBoard({ ...createBoard("Synthetic"), nodes });
const patched = (board: Board, id: string, patch: Partial<Omit<BoardNode, "id">> | undefined) => {
  assert.ok(patch);
  return applyBatch(board, { baseRevision: board.revision, edits: [{ type: "updateNode", id, patch }] });
};
const node = (board: Board, id = "t") => board.nodes.find(item => item.id === id)!;
const asTable = (style?: TableStyle) => patched(boardOf({ ...sheet, ...(style && { tableStyle: style }) }), "t", viewPatch(sheet, "table"));

test("an earlier board opens as a Sheet and is not rewritten", () => {
  const saved = serializeBoardText(boardOf(sheet, code));
  const opened = parseBoardText(saved, validateBoard);
  assert.deepEqual(node(opened), sheet);
  assert.equal(serializeBoardText(opened), saved);
  assert.doesNotMatch(saved, /"(view|tableStyle|sheet|clean|collapsed)"/);
});

test("Sheet to Table and back keeps the cells, the header and the Sheet's size, one undo step each", () => {
  const board = boardOf(sheet), table = patched(board, "t", viewPatch(sheet, "table"));
  assert.deepEqual([node(table).cells, node(table).header, node(table).view], [cells, true, "table"]);
  assert.deepEqual(node(table).sheet, { width: 520, height: 260 });
  assert.equal(node(table).width, 520);
  const styled = patched(table, "t", stylePatch(node(table), { look: "banded" }));
  const back = patched(styled, "t", viewPatch(node(styled), "sheet"));
  assert.deepEqual({ ...node(back), tableStyle: undefined }, { ...sheet, tableStyle: undefined });
  // The style waits for the next time the Table shows.
  assert.equal(node(patched(back, "t", viewPatch(node(back), "table"))).tableStyle?.look, "banded");
  assert.deepEqual(undoBatch(table, board).nodes, board.nodes);
  assert.equal(viewPatch(sheet, "sheet"), undefined);
});

test("the layout is one fixed answer: it fills the width, holds all the text and repeats exactly", () => {
  for (const density of [undefined, "compact"] as const) for (const width of [240, 380, 520, 900]) {
    const layout = fitTable({ cells, header: true, width, tableStyle: { density } });
    assert.equal(layout.columns.reduce((a, b) => a + b, 0), layout.width - 2);
    assert.equal(layout.rows.reduce((a, b) => a + b, 0), layout.height - 2);
    assert.ok(layout.width >= width && layout.columns.every(size => size >= tableMinColumn));
    layout.lines.forEach((row, r) => row.forEach((lines, c) => {
      const room = layout.columns[c] - layout.padX * 2 - 1;
      assert.ok(lines.every(line => textWidth(line, r === 0) <= room + 1e-6), `${r},${c} at ${width}`);
      assert.ok(lines.length * 18 + layout.padY * 2 + 1 <= layout.rows[r]);
      assert.equal(lines.join("").replace(/\s/g, ""), cells[r][c].replace(/\s/g, ""), "nothing is lost");
    }));
    // A copy of the cells, as another client reads them, gets the same numbers. So does laying out the result.
    assert.deepEqual(fitTable({ cells: structuredClone(cells), header: true, width: layout.width, tableStyle: { density } }), layout);
  }
  // Short text stays on one line while the long column wraps.
  assert.ok(fitTable({ cells: [["Bench A", "word ".repeat(40), "Desk 2"]], width: 400 }).lines[0].every((lines, c) => c === 1 || lines.length === 1));
  assert.ok(fitTable({ cells, header: true, width: 300 }).height > fitTable({ cells, header: true, width: 900 }).height);
});

test("awkward text still fits: long words break, blank cells hold a line, and many columns widen the table", () => {
  assert.deepEqual(wrapText("", 100), [""]);
  assert.deepEqual(wrapText("a\n\nb", 100), ["a", "", "b"]);
  const word = "x".repeat(maxCellLength), lines = wrapText(word, 60);
  assert.equal(lines.join(""), word);
  assert.deepEqual(wrapText("漢字漢字漢字", 45).join(""), "漢字漢字漢字");
  assert.equal(wrapText("👋🏽👋🏽👋🏽👋🏽", 30).join(""), "👋🏽👋🏽👋🏽👋🏽");
  const wide = fitTable({ cells: blankCells(1, 40), width: 300 });
  assert.equal(wide.width, 40 * tableMinColumn + 2);
  assert.deepEqual([0, 1, 2, 3].map(row => isBand(row, true)), [false, false, true, false]);
  assert.deepEqual([0, 1, 2, 3].map(row => isBand(row, false)), [false, true, false, true]);
});

test("the stored size follows the text in the same step as the edit, whatever size was sent", () => {
  const board = asTable();
  const longer = patched(board, "t", { cells: [...cells, ["Archive", "Later ".repeat(60), "3"]] });
  assert.ok(node(longer).height > node(board).height);
  assert.equal(longer.revision, board.revision + 1);
  const claimed = patched(board, "t", { height: 9 });
  assert.equal(node(claimed).height, node(board).height);
});

test("each corner resizes a Table's width, the height follows, and the opposite corner stays", () => {
  const table = node(asTable());
  for (const corner of corners) for (const by of [-160, 200]) {
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    const next = resized(table, { x: west ? -by : by, y: 70 }, corner);
    assert.equal(next.width, table.width + by);
    assert.equal(next.height, fitTable({ cells, header: true, width: next.width }).height);
    assert.equal(west ? next.x + next.width : next.x, west ? table.x + table.width : table.x);
    assert.equal(north ? next.y + next.height : next.y, north ? table.y + table.height : table.y);
  }
});

test("styles are validated, defaults are not stored, and alignment follows its column", () => {
  const load = (change: object) => () => boardOf({ ...sheet, view: "table", ...change } as BoardNode);
  assert.equal(node(load({ tableStyle: { look: "grid", density: "comfortable", align: ["left", "left", "left"] } })()).tableStyle, undefined);
  assert.deepEqual(node(load({ tableStyle: { align: ["left", "right"] } })()).tableStyle, { align: ["left", "right", "left"] });
  assert.throws(load({ tableStyle: { look: "neon" } }), /look/);
  assert.throws(load({ tableStyle: { density: "tight" } }), /density/);
  assert.throws(load({ tableStyle: { align: ["up"] } }), /align/);
  assert.throws(load({ tableStyle: { color: "red" } }), /Unsupported field/);
  assert.throws(load({ view: "chart" }), /view/);
  assert.throws(load({ view: undefined, sheet: { width: 1, height: 1 } }), /sheet/);
  assert.throws(load({ collapsed: 200 }), /collapsed/);
  assert.throws(() => boardOf({ id: "b", type: "box", x: 0, y: 0, width: 9, height: 9, label: "", view: "table" }), /not a table/);
  assert.throws(() => boardOf({ id: "b", type: "box", x: 0, y: 0, width: 9, height: 9, label: "", clean: true }), /clean/);
  assert.equal(stylePatch(sheet, { look: "grid" }), undefined, "choosing the current look is not an undo step");

  const at = (column: number) => ({ anchor: { row: 0, column }, focus: { row: 0, column } });
  const state = { cells, header: true, selection: at(2) };
  const right = applyTableAction(state, { type: "align", to: "right" });
  assert.ok(!("refuse" in right));
  assert.deepEqual(right.align, ["left", "left", "right"]);
  const inserted = applyTableAction({ ...right, selection: at(0) }, { type: "insertColumn", where: "left" });
  assert.ok(!("refuse" in inserted));
  assert.deepEqual(inserted.align, ["left", "left", "left", "right"]);
  const removed = applyTableAction({ ...inserted, selection: at(1) }, { type: "deleteColumns" });
  assert.ok(!("refuse" in removed));
  assert.deepEqual(removed.align, ["left", "left", "right"]);
});

test("clean and collapse toggle in one step each and restore what was there", () => {
  const board = boardOf(sheet, code);
  for (const id of ["t", "c"]) {
    const clean = patched(board, id, cleanPatch(node(board, id)));
    assert.equal(node(clean, id).clean, true);
    assert.deepEqual(node(patched(clean, id, cleanPatch(node(clean, id))), id), node(board, id));
    const folded = patched(board, id, collapsePatch(node(board, id)));
    assert.deepEqual([node(folded, id).height, node(folded, id).collapsed], [collapsedHeight, node(board, id).height]);
    assert.equal(resized(node(folded, id), { x: 40, y: 90 }, "se").height, collapsedHeight);
    assert.deepEqual(node(patched(folded, id, collapsePatch(node(folded, id))), id), node(board, id));
  }
  // A collapsed Sheet shown as a Table opens, and its Sheet gets the full height back.
  const folded = node(patched(board, "t", collapsePatch(node(board))));
  const table = patched(boardOf(folded), "t", viewPatch(folded, "table"));
  assert.deepEqual([node(table).collapsed, node(table).sheet], [undefined, { width: 520, height: 260 }]);
  assert.equal(collapsePatch(node(table)), undefined);
  assert.equal(cleanPatch({ ...code, type: "box" }), undefined);
});

test("files, same-board paste and cross-drawing paste keep the view, style, clean flag and restore sizes", () => {
  const board = boardOf(
    { ...node(asTable()), tableStyle: { look: "rows", density: "compact", align: ["left", "center", "right"] }, clean: true },
    { ...code, clean: true, height: collapsedHeight, collapsed: 280 });
  assert.deepEqual(parseBoardText(serializeBoardText(board), validateBoard), board);
  const copy = captureCanvasCopy(board, new Set(["t", "c"]))!;
  rememberCanvasCopy(copy);
  const across = readCanvasCopy(copy.text, "another-board")!;
  assert.ok("copy" in across && !across.skipped);
  for (const [target, from] of [[board, copy], [createBoard(), across.copy]] as const) {
    const pasted = applyBatch(target, { baseRevision: target.revision, edits: canvasPasteEdits(from, { x: 900, y: 0 }).edits }).nodes.slice(-2);
    pasted.forEach((item, i) => {
      const { id: _a, x: _b, y: _c, ...kept } = item, { id: _d, x: _e, y: _f, ...original } = board.nodes[i];
      assert.deepEqual(kept, original);
    });
  }
});

test("graph JSON names the presentation and still lists all content", () => {
  const valid = new Ajv().compile(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  const board = boardOf({ ...node(asTable()), tableStyle: { look: "rows" }, clean: true }, { ...code, collapsed: 280 });
  const graph = JSON.parse(exportGraph(board));
  const ok = valid(graph) as boolean;
  assert.ok(ok, JSON.stringify(valid.errors));
  const [c, t] = graph.nodes;
  assert.deepEqual([t.view, t.tableStyle, t.clean, t.cells, t.sheet], ["table", { look: "rows" }, true, cells, undefined]);
  assert.deepEqual([c.collapsed, c.height, c.source], [true, collapsedHeight, code.source]);
  assert.ok(!valid({ ...graph, nodes: [{ ...c, view: "table" }] }));
});

test("the picture of a Table has every cell, escaped and redacted, in the stored size", async () => {
  for (const look of ["grid", "rows", "minimal", "banded"] as const) {
    const board = asTable({ look, align: ["left", "center", "right"] });
    const svg = await exportSvg(board);
    const { width, height } = node(board);
    assert.ok(svg.includes(`<rect x="100" y="80" width="${width}" height="${height}" rx="8"`));
    assert.match(svg, /&lt;b&gt;by/);
    assert.match(svg, /\[link\]/);
    assert.doesNotMatch(svg, /<b>|secret|token=|… /);
    for (const word of ["Capture", "Publish", "drops", "note"]) assert.ok(svg.includes(word), word);
    assert.match(svg, /text-anchor="end"[^>]*font-weight="600"/);
  }
});

test("clean and collapsed panels look the same in a picture as on the board", async () => {
  const open = await exportSvg(boardOf(code)), clean = await exportSvg(boardOf({ ...code, clean: true }));
  assert.ok(open.includes("Loader") && !clean.includes("Loader") && clean.includes("three"));
  const folded = await exportSvg(boardOf({ ...code, collapsed: 280 }, { ...sheet, collapsed: 260 }));
  assert.match(folded, /Plain text · 3 lines collapsed|3 lines collapsed/);
  assert.match(folded, /4 × 3 collapsed/);
  assert.doesNotMatch(folded, /three|Capture/);
});
