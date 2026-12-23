import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Ajv from "ajv";
import { captureCanvasCopy, canvasPasteEdits, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { cloudSync } from "./cloud-sync.ts";
import { BoardServiceError } from "./cloud.ts";
import { exportGraph, type readGraph } from "./graph-export.ts";
import { withTables } from "./markdown-export.ts";
import { applyBatch, createBoard, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { parseBoardText, serializeBoardText } from "./portable-file.ts";
import { corners, resized } from "./resize.ts";
import { exportSvg } from "./svg-export.ts";
import {
  applyTableAction, blankCells, cellName, columnName, formatTsv, maxCellLength, maxTableColumns, maxTableRows, parseTsv,
  rangeOf, spansCells, tableFits, tableMarkdown, withCell, type Selection, type TableState,
} from "./table.ts";
import { runTableAction } from "./table-actions.ts";
import { tableSelection, tableKey } from "./table-view.ts";
import { useDocument } from "./use-document.ts";

// Awkward on purpose: markup, quotes, tabs, line breaks, a pipe, Unicode and a URL.
const awkward = [
  ["Name", "Notes", "Link"],
  ["<img src=x onerror=alert(1)>", 'He said "hi"\tthen\nleft', "https://secret.example/?k=1"],
  ["a | b", "é 👋🏽\u2028", "=1+1"],
];
const table: BoardNode = { id: "t", type: "table", x: 100, y: 80, width: 440, height: 240, label: "", cells: awkward, header: true };
const run = (board: Board, ...edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const start = () => run(createBoard("Synthetic"), { type: "create", node: table });
const cellsOf = (board: Board, id = "t") => board.nodes.find(node => node.id === id)?.cells;
const at = (row: number, column: number): Selection => ({ anchor: { row, column }, focus: { row, column } });
const state = (cells = blankCells(), selection = at(0, 0), header = true): TableState => ({ cells, header, selection });
const result = (value: ReturnType<typeof applyTableAction>) => {
  assert.ok(!("refuse" in value), "refuse" in value ? value.refuse : "");
  return value;
};

const data = new Map<string, string>();
Object.assign(globalThis, { window: { navigator: {}, localStorage: {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value); },
  removeItem: (key: string) => { data.delete(key); },
} } });
function open(...args: Parameters<typeof useDocument>) {
  data.clear();
  let doc!: ReturnType<typeof useDocument>;
  renderToStaticMarkup(createElement(() => { doc = useDocument(...args); return null; }));
  return doc;
}

test("spreadsheet text parses quoted tabs, line breaks and quotes, and formats back the same", () => {
  assert.deepEqual(parseTsv("a\tb\r\nc\td\r\n"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseTsv('"x\ty"\t"line 1\nline 2"\t"say ""hi"""\nz'), [["x\ty", "line 1\nline 2", 'say "hi"'], ["z", "", ""]]);
  assert.deepEqual(parseTsv("single"), [["single"]]);
  assert.deepEqual(parseTsv("a\n\nb"), [["a"], [""], ["b"]]);
  // A stray quote is text, never a reason to lose the rest.
  assert.deepEqual(parseTsv('5" pipe\t"open'), [['5" pipe', '"open']]);
  assert.deepEqual(parseTsv('"a"b\tc'), [['"a"b', "c"]]);
  assert.deepEqual(parseTsv("=SUM(A1:A2)\t@cmd"), [["=SUM(A1:A2)", "@cmd"]]);
  assert.deepEqual(parseTsv("<b>x</b>"), [["<b>x</b>"]]);
  assert.deepEqual(parseTsv(formatTsv(awkward)), awkward);
  assert.equal(formatTsv(awkward, { top: 1, left: 1, bottom: 1, right: 1 }), '"He said ""hi""\tthen\nleft"');
  assert.ok(spansCells("a\tb") && spansCells("a\nb") && !spansCells("one") && !spansCells("one\n"));
});

test("names follow spreadsheets", () => {
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(columnName), ["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  assert.equal(cellName({ row: 4, column: 27 }), "AB5");
});

test("cells and the header flag survive saved files, repeat validation, same-board and cross-drawing paste", () => {
  const board = start();
  const opened = parseBoardText(serializeBoardText(board), validateBoard);
  assert.deepEqual(cellsOf(opened), awkward);
  assert.equal(opened.nodes[0].header, true);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(opened))).nodes[0], opened.nodes[0]);

  const copy = captureCanvasCopy(board, new Set(["t"]))!;
  const here = run(board, ...canvasPasteEdits(copy, { x: 900, y: 0 }).edits);
  assert.deepEqual(here.nodes.map(node => node.cells), [awkward, awkward]);
  assert.equal(here.nodes[1].header, true);

  rememberCanvasCopy(copy);
  const paste = readCanvasCopy(copy.text, "another-board")!;
  assert.ok("copy" in paste && !paste.skipped);
  const there = run(createBoard(), ...canvasPasteEdits(paste.copy, { x: 0, y: 0 }).edits);
  assert.deepEqual(there.nodes[0].cells, awkward);
});

test("a table with a private review link stays on its own drawing", () => {
  const secret = run(start(), { type: "updateNode", id: "t", patch: { cells: [[`open /#view=board.${"a".repeat(64)}`]] } });
  const copy = captureCanvasCopy(secret, new Set(["t"]))!;
  rememberCanvasCopy(copy);
  const paste = readCanvasCopy(copy.text, "another-board")!;
  assert.ok("error" in paste && /review links/.test(paste.error));
});

test("malformed table records are rejected and other nodes cannot carry cells", () => {
  const load = (node: object) => () => validateBoard({ ...createBoard(), nodes: [node] });
  assert.throws(load({ ...table, cells: undefined }), /cells/);
  assert.throws(load({ ...table, cells: [] }), /rows/);
  assert.throws(load({ ...table, cells: [[]] }), /columns/);
  assert.throws(load({ ...table, cells: [["a", "b"], ["c"]] }), /same length|must have 2 cells/);
  assert.throws(load({ ...table, cells: [["a", 7]] }), /must be text/);
  assert.throws(load({ ...table, cells: "a\tb" }), /rows/);
  assert.throws(load({ ...table, cells: [["\u0000"]] }), /cannot be stored/);
  assert.throws(load({ ...table, header: "yes" }), /header/);
  assert.throws(load({ ...table, fill: "#ffffff" }), /plain label/);
  assert.throws(load({ ...table, source: "x" }), /not a code panel/);
  assert.throws(load({ id: "b", type: "box", x: 0, y: 0, width: 10, height: 10, label: "", cells: [["a"]] }), /not a table/);
  assert.throws(load({ ...table, header: false, extra: 1 }), /Unsupported field/);
  assert.equal(validateBoard({ ...createBoard(), nodes: [{ ...table, header: false }] }).nodes[0].header, undefined);
});

test("size limits refuse the whole edit and never truncate", () => {
  const big = (rows: number, columns: number, text = "") => blankCells(rows, columns).map(row => row.map(() => text));
  assert.throws(() => run(createBoard(), { type: "create", node: { ...table, cells: big(maxTableRows + 1, 1) } }), /rows/);
  assert.throws(() => run(createBoard(), { type: "create", node: { ...table, cells: big(1, maxTableColumns + 1) } }), /columns/);
  assert.throws(() => run(createBoard(), { type: "create", node: { ...table, cells: [["x".repeat(maxCellLength + 1)]] } }), /characters/);
  // 200 × 40 cells of 100 characters is over 256 KiB.
  assert.throws(() => run(createBoard(), { type: "create", node: { ...table, cells: big(200, 40, "y".repeat(100)) } }), /256 KiB/);
  const board = start();
  assert.ok(tableFits(board, "t", big(3, 3, "ok"), false));
  assert.ok(!tableFits(board, "t", big(200, 40, "y".repeat(100)), false));
  // Several tables share 512 KiB.
  const wide = (id: string) => ({ ...table, id, cells: big(120, 40, "z".repeat(40)) });
  const two = run(createBoard(), { type: "create", node: wide("a") }, { type: "create", node: wide("b") });
  assert.ok(!tableFits(two, "a", big(200, 40, "z".repeat(40)), false));
  assert.throws(() => run(two, { type: "create", node: wide("c") }), /512 KiB/);
  // A hosted board must also fit in 1 MiB.
  const padded = { nodes: [{ id: "t", cells: [["a"]] }, { id: "pad", label: "x".repeat(1024 * 1024) }] };
  assert.ok(!tableFits(padded, "t", [["b"]], true));
  assert.ok(tableFits(padded, "t", [["b"]], false));
});

test("rows and columns insert and delete around the selection, and keep at least one", () => {
  const cells = [["a", "b", "c"], ["d", "e", "f"], ["g", "h", "i"]];
  let next = result(applyTableAction(state(cells, at(1, 1)), { type: "insertRow", where: "above" }));
  assert.deepEqual(next.cells, [["a", "b", "c"], ["", "", ""], ["d", "e", "f"], ["g", "h", "i"]]);
  assert.deepEqual(next.selection, at(1, 1));
  next = result(applyTableAction(state(cells, at(1, 1)), { type: "insertRow", where: "below" }));
  assert.deepEqual(next.cells[2], ["", "", ""]);
  assert.deepEqual(next.selection, at(2, 1));
  next = result(applyTableAction(state(cells, at(1, 1)), { type: "insertColumn", where: "left" }));
  assert.deepEqual(next.cells[1], ["d", "", "e", "f"]);
  next = result(applyTableAction(state(cells, at(1, 1)), { type: "insertColumn", where: "right" }));
  assert.deepEqual(next.cells[1], ["d", "e", "", "f"]);
  assert.deepEqual(next.selection, at(1, 2));
  // A range deletes every row or column it touches.
  next = result(applyTableAction(state(cells, { anchor: { row: 0, column: 0 }, focus: { row: 1, column: 1 } }), { type: "deleteRows" }));
  assert.deepEqual(next.cells, [["g", "h", "i"]]);
  next = result(applyTableAction(state(cells, { anchor: { row: 0, column: 1 }, focus: { row: 2, column: 2 } }), { type: "deleteColumns" }));
  assert.deepEqual(next.cells, [["a"], ["d"], ["g"]]);
  const all = applyTableAction(state(cells, { anchor: { row: 0, column: 0 }, focus: { row: 2, column: 0 } }), { type: "deleteRows" });
  assert.ok("refuse" in all && /at least one row/.test(all.refuse));
  assert.ok("refuse" in applyTableAction(state([["x"]]), { type: "deleteColumns" }));
  const full = applyTableAction(state(blankCells(maxTableRows, 1)), { type: "insertRow", where: "below" });
  assert.ok("refuse" in full && /200 rows/.test(full.refuse));
  assert.ok("refuse" in applyTableAction(state(blankCells(1, maxTableColumns)), { type: "insertColumn", where: "left" }));
});

test("clear and header changes touch only what they name", () => {
  const cells = [["a", "b"], ["c", ""]];
  const range = { anchor: { row: 0, column: 0 }, focus: { row: 0, column: 1 } };
  const cleared = result(applyTableAction(state(cells, range), { type: "clear" }));
  assert.deepEqual(cleared.cells, [["", ""], ["c", ""]]);
  assert.ok(cleared.changed);
  assert.ok(!result(applyTableAction(state(cells, at(1, 1)), { type: "clear" })).changed);
  assert.equal(result(applyTableAction(state(cells), { type: "header", on: false })).header, false);
  assert.ok(!result(applyTableAction(state(cells), { type: "header", on: true })).changed);
  assert.equal(withCell(cells, { row: 1, column: 1 }, "z")![1][1], "z");
  assert.equal(withCell(cells, { row: 5, column: 0 }, "z"), undefined);
  assert.deepEqual(rangeOf({ anchor: { row: 3, column: 0 }, focus: { row: 1, column: 2 } }), { top: 1, bottom: 3, left: 0, right: 2 });
});

test("paste fills from the active cell, grows the table and fills a selection with one value", () => {
  const cells = [["a", "b"], ["c", "d"]];
  const next = result(applyTableAction(state(cells, at(1, 1)), { type: "paste", values: parseTsv("1\t2\t3\n4\t5\t6") }));
  assert.deepEqual(next.cells, [["a", "b", "", ""], ["c", "1", "2", "3"], ["", "4", "5", "6"]]);
  assert.deepEqual(next.selection, { anchor: { row: 1, column: 1 }, focus: { row: 2, column: 3 } });
  const filled = result(applyTableAction(state(cells, { anchor: { row: 0, column: 0 }, focus: { row: 1, column: 0 } }),
    { type: "paste", values: [["x"]] }));
  assert.deepEqual(filled.cells, [["x", "b"], ["x", "d"]]);
  const single = result(applyTableAction(state(cells, at(0, 1)), { type: "paste", values: [["only"]] }));
  assert.deepEqual(single.cells, [["a", "only"], ["c", "d"]]);
  // Past the limits, nothing changes at all.
  const rows = parseTsv(Array.from({ length: maxTableRows + 1 }, () => "v").join("\n"));
  assert.ok("refuse" in applyTableAction(state(cells), { type: "paste", values: rows }));
  assert.ok("refuse" in applyTableAction(state(cells, at(0, 1)), { type: "paste", values: [Array(maxTableColumns).fill("v")] }));
  assert.ok("refuse" in applyTableAction(state(cells), { type: "paste", values: [["x".repeat(maxCellLength + 1)]] }));
  assert.ok("refuse" in applyTableAction(state(cells), { type: "paste", values: [["\u0007"]] }));
  // Formulas, markup and URLs are text.
  assert.equal(result(applyTableAction(state(cells), { type: "paste", values: parseTsv("=HYPERLINK(\"https://x.example\")") })).cells[0][0],
    '=HYPERLINK("https://x.example")');
});

test("typing is one undo step, joins other edits in order, and flushes before undo, save or a switch", async () => {
  const doc = open();
  doc.commit({ type: "create", node: table });
  const { id } = doc.current;
  doc.writeCell("t", 0, 0, "N");
  doc.writeCell("t", 0, 0, "New");
  assert.equal(cellsOf(doc.current)![0][0], "Name", "held until the cell is done");
  doc.flush();
  assert.equal(cellsOf(doc.current)![0][0], "New");
  assert.equal((JSON.parse(data.get("vic-jam:board:" + id)!) as Board).nodes[0].cells![0][0], "New", "stored at once");
  doc.history();
  assert.equal(cellsOf(doc.current)![0][0], "Name");
  doc.history(true);
  assert.equal(cellsOf(doc.current)![0][0], "New");

  // Undo asked for mid-typing commits the text, then undoes exactly it.
  doc.writeCell("t", 1, 1, "typed");
  doc.history();
  assert.equal(cellsOf(doc.current)![1][1], awkward[1][1]);
  doc.history(true);
  assert.equal(cellsOf(doc.current)![1][1], "typed");

  // Escape drops a draft.
  doc.writeCell("t", 2, 0, "nope");
  doc.discardCell();
  doc.flush();
  assert.equal(cellsOf(doc.current)![2][0], "a | b");

  // Switching boards right away keeps the text.
  const other = createBoard("Other");
  const { boardFiles } = await import("./files.ts");
  await boardFiles.save(other);
  doc.writeCell("t", 2, 2, "kept");
  await doc.openDraft(other.id);
  await doc.openDraft(id);
  assert.equal(cellsOf(doc.current)![2][2], "kept");
});

test("a change to another cell while typing stays, and a cell that is gone drops its draft", () => {
  const doc = open();
  doc.commit({ type: "create", node: table });
  doc.writeCell("t", 0, 1, "mine");
  // Another change lands before the cell is done: the typing is committed first and both stay.
  tableSelection.set(tableKey(doc.current.id, "t"), at(2, 0));
  assert.ok(runTableAction(doc, doc.current.id, "t", { type: "paste", values: [["theirs"]] }, false));
  assert.deepEqual([cellsOf(doc.current)![0][1], cellsOf(doc.current)![2][0]], ["mine", "theirs"]);
  doc.writeCell("t", 2, 2, "orphan");
  doc.commit({ type: "updateNode", id: "t", patch: { cells: [["only"]] } });
  assert.deepEqual(cellsOf(doc.current), [["only"]]);
  doc.history();
  assert.equal(cellsOf(doc.current)![0][1], "mine", "only the replacement is undone");
});

test("row, column, paste and clear are single undo steps with redo, and the selection follows", () => {
  const doc = open();
  doc.commit({ type: "create", node: { ...table, cells: blankCells(), header: true } });
  const key = tableKey(doc.current.id, "t");
  tableSelection.set(key, at(1, 1));
  const said: string[] = [];
  const host = { flush: doc.flush, commit: doc.commit, setError: (message: string) => said.push(message), get current() { return doc.current; } };
  const act = (action: Parameters<typeof runTableAction>[3]) => assert.ok(runTableAction(host, doc.current.id, "t", action, false));
  act({ type: "insertRow", where: "below" });
  assert.equal(cellsOf(doc.current)!.length, 4);
  assert.deepEqual(tableSelection.get(key), at(2, 1));
  act({ type: "paste", values: parseTsv("x\ty\nz\tw") });
  assert.deepEqual(cellsOf(doc.current)![2].slice(1), ["x", "y"]);
  act({ type: "clear" });
  assert.equal(cellsOf(doc.current)![3][2], "");
  act({ type: "header", on: false });
  assert.equal(doc.current.nodes[0].header, undefined);
  for (let i = 0; i < 4; i++) doc.history();
  assert.deepEqual(cellsOf(doc.current), blankCells());
  assert.equal(doc.current.nodes[0].header, true);
  doc.history(true);
  assert.equal(cellsOf(doc.current)!.length, 4);
  // A refused action changes nothing and says why.
  tableSelection.set(key, { anchor: { row: 0, column: 0 }, focus: { row: 3, column: 0 } });
  assert.equal(runTableAction(host, doc.current.id, "t", { type: "deleteRows" }, false), false);
  assert.match(said.join(), /at least one row/);
  assert.equal(cellsOf(doc.current)!.length, 4);
});

test("viewers and a hosted board's size: reviews refuse writes, and an oversized cloud edit is refused whole", () => {
  const view = open(start());
  view.writeCell("t", 0, 0, "x");
  view.flush();
  assert.deepEqual(cellsOf(view.current), awkward);

  const board = start();
  const sync = cloudSync({ board, persist: () => {}, online: () => true, loadImage: async () => new Blob(), service: {} as never });
  const doc = open(undefined, sync);
  const filler = Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, type: "box" as const, x: i, y: 0, width: 10, height: 10, label: "q".repeat(15_000) }));
  doc.commit(...filler.map(node => ({ type: "create" as const, node })));
  const before = doc.current;
  const rows = Array.from({ length: 150 }, () => Array.from({ length: 10 }, () => "w".repeat(200)));
  assert.equal(doc.commit({ type: "updateNode", id: "t", patch: { cells: rows } }), undefined);
  assert.equal(doc.current, before);
});

test("a conflicting cloud save keeps typed cells and their recovery journal", async () => {
  const board = start();
  const journal: unknown[] = [];
  const sync = cloudSync({
    board, persist: entry => journal.push(entry), online: () => true, loadImage: async () => new Blob(),
    service: { save: async () => { throw new BoardServiceError(409, "changed"); } } as never,
  });
  sync.start();
  sync.stage(run(board, { type: "updateNode", id: "t", patch: { cells: [["newer typing"]] } }));
  await sync.retry();
  assert.equal(sync.snapshot().status, "Conflict");
  assert.equal(cellsOf(sync.snapshot().board)![0][0], "newer typing");
  sync.stage(run(sync.snapshot().board, { type: "updateNode", id: "t", patch: { cells: [["newest typing"]] } }));
  assert.equal(cellsOf((journal.at(-1) as { board: Board }).board)![0][0], "newest typing");
  sync.stop();
});

test("each corner resizes against the opposite one, down to a usable minimum", () => {
  for (const corner of corners) {
    const smaller = resized(table, { x: corner.endsWith("w") ? 900 : -900, y: corner.startsWith("n") ? 900 : -900 }, corner);
    assert.deepEqual([smaller.width, smaller.height], [320, 168]);
    const opposite = { x: corner.endsWith("w") ? table.x + table.width : table.x, y: corner.startsWith("n") ? table.y + table.height : table.y };
    assert.equal(corner.endsWith("w") ? smaller.x + smaller.width : smaller.x, opposite.x);
    assert.equal(corner.startsWith("n") ? smaller.y + smaller.height : smaller.y, opposite.y);
  }
  assert.equal(resized(table, { x: 100, y: 50 }, "se").width, 540);
});

test("graph, SVG and Markdown carry cells, escape them, and say what a picture leaves out", async () => {
  const board = start();
  const graph = JSON.parse(exportGraph(board));
  const schema = JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8"));
  const valid = new Ajv().compile<ReturnType<typeof readGraph>>(schema);
  assert.ok(valid(graph), JSON.stringify(valid.errors));
  assert.deepEqual(graph.nodes[0].cells, awkward);
  assert.equal(graph.nodes[0].header, true);
  assert.ok(!valid({ ...graph, nodes: [{ ...graph.nodes[0], cells: undefined }] }));

  const svg = await exportSvg(board);
  assert.match(svg, /&lt;img src=x/);
  assert.doesNotMatch(svg, /<img|secret\.example/);
  assert.match(svg, /font-weight="700"/);
  assert.ok(!svg.includes("… "), "a table that fits is complete");

  const long = run(board, { type: "updateNode", id: "t", patch: { cells: Array.from({ length: 30 }, (_, r) => Array.from({ length: 6 }, (_, c) => `r${r}c${c}`)) } });
  const cut = await exportSvg(long);
  assert.match(cut, /… \d+ more rows, \d+ more columns/);
  assert.doesNotMatch(cut, /r29c5/);
  assert.match(exportGraph(long), /r29c5/);

  const md = tableMarkdown(awkward, true);
  assert.equal(md.split("\n")[0], "| Name | Notes | Link |");
  assert.equal(md.split("\n")[1], "| --- | --- | --- |");
  assert.ok(md.includes("&lt;") === false && md.includes("\\<img src=x onerror=alert\\(1\\)\\>"));
  assert.ok(md.includes("a \\| b") && md.includes('He said "hi" then<br>left'));
  assert.equal(tableMarkdown([["a"], ["b"]], false), "|  |\n| --- |\n| a |\n| b |\n");
  assert.equal(withTables("Notes", [table]).startsWith("Notes\n\n## Table\n\n| Name |"), true);
});
