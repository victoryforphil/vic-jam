import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { EditorState, type Transaction } from "@codemirror/state";
import { indentUnit, syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { captureCanvasCopy, canvasPasteEdits, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { cloudSync } from "./cloud-sync.ts";
import { BoardServiceError } from "./cloud.ts";
import { codeAllowance, codeBytes, indentation, lineSeparator, maxCodeBytes } from "./code.ts";
import { escape, shiftTab, tab } from "./code-keys.ts";
import { loadLanguage } from "./code-languages.ts";
import { exportGraph, type GraphV1 } from "./graph-export.ts";
import { withCodePanels } from "./markdown-export.ts";
import { applyBatch, createBoard, keepDocuments, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { parseBoardText, serializeBoardText } from "./portable-file.ts";
import { corners, resized } from "./resize.ts";
import { exportSvg } from "./svg-export.ts";

// Every awkward thing at once: tabs, CRLF mixed with LF, trailing spaces and newline, Unicode and markup.
const source = "def greet(name):\r\n\tprint(f\"hi {name} 👋🏽\")  \n# <script>alert(1)</script> é\u2028 ``` \n\n";
const panel: BoardNode = { id: "panel", type: "code", x: 100, y: 80, width: 440, height: 280, label: "greet.py",
  source, language: "python" };
const run = (board: Board, ...edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const start = () => run(createBoard("Synthetic"), { type: "create", node: panel });
const sourceOf = (board: Board, id = "panel") => board.nodes.find(node => node.id === id)?.source;

const graphSchema = JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8"));
const validGraph = new Ajv().compile<GraphV1>(graphSchema);

const snippets = [
  {
    language: "protobuf", name: "Protocol Buffers", filename: "greeting.proto",
    doc: 'syntax = "proto3";\r\nmessage Greeting {\r\n  string text = 1;  \r\n}\r\n// Greeting schema\r\n',
    tokens: { message: "tok-keyword", '"proto3"': "tok-string", "1": "tok-number", "// Greeting schema": "tok-comment" },
  },
  {
    language: "toml", name: "TOML", filename: "settings.toml",
    doc: '# Greeting settings\n[app]\ntext = "Bonjour, café"  \nport = 3000\n',
    tokens: { "[app]": "tok-atom", port: "tok-propertyName", '"Bonjour, café"': "tok-string", "3000": "tok-number", "# Greeting settings": "tok-comment" },
  },
] as const;

for (const { language, name, filename, doc, tokens } of snippets) {
  test(`${name} highlights code tokens`, async () => {
    const state = EditorState.create({
      doc, extensions: [await loadLanguage(language), EditorState.lineSeparator.of(lineSeparator(doc))],
    });
    const highlighted = new Map<string, string>();
    highlightTree(syntaxTree(state), classHighlighter, (from, to, classes) => {
      highlighted.set(state.sliceDoc(from, to), classes);
    });
    for (const [text, classes] of Object.entries(tokens)) {
      assert.equal(highlighted.get(text), classes, text);
    }
  });

  test(`${name} source survives changing language, reopening, and export`, () => {
    const before = run(createBoard(), { type: "create", node: { ...panel, label: filename, source: doc, language: "plain" } });
    const changed = run(before, { type: "updateNode", id: panel.id, patch: { language } });
    const reopened = parseBoardText(serializeBoardText(changed), validateBoard);
    const [node] = reopened.nodes;
    assert.equal(node.language, language);
    assert.equal(node.source, doc);

    const graph = JSON.parse(exportGraph(reopened));
    assert.ok(validGraph(graph), JSON.stringify(validGraph.errors));
    assert.equal(graph.nodes[0].language, language);
    assert.equal(graph.nodes[0].source, doc);
    assert.equal(withCodePanels("", [node]), `## ${filename} (${name})\n\n\`\`\`${language}\n${doc}\`\`\`\n`);
  });
}

test("source and language survive saved files, repeat validation and same-board and cross-drawing paste", () => {
  const board = start();
  const opened = parseBoardText(serializeBoardText(board), validateBoard);
  assert.equal(sourceOf(opened), source);
  assert.equal(opened.nodes[0].language, "python");

  const copy = captureCanvasCopy(board, new Set(["panel"]))!;
  const here = run(board, ...canvasPasteEdits(copy, { x: 900, y: 0 }).edits);
  assert.deepEqual(here.nodes.map(node => [node.source, node.language]), [[source, "python"], [source, "python"]]);

  rememberCanvasCopy(copy);
  const paste = readCanvasCopy(copy.text, "another-board")!;
  assert.ok("copy" in paste && !paste.skipped);
  const there = run(createBoard(), ...canvasPasteEdits(paste.copy, { x: 0, y: 0 }).edits);
  assert.equal(there.nodes[0].source, source);
  assert.equal(there.nodes[0].language, "python");
});

test("code with a private review link stays on its own drawing", () => {
  const secret = run(start(), { type: "updateNode", id: "panel", patch: { source: `open("/#view=board.${"a".repeat(64)}")` } });
  const copy = captureCanvasCopy(secret, new Set(["panel"]))!;
  rememberCanvasCopy(copy);
  const paste = readCanvasCopy(copy.text, "another-board")!;
  assert.ok("error" in paste && /review links/.test(paste.error));
});

test("malformed code fields are rejected and other nodes cannot carry them", () => {
  const load = (node: object) => () => validateBoard({ ...createBoard(), nodes: [node] });
  assert.throws(load({ ...panel, language: "cobol" }), /language/);
  assert.throws(load({ ...panel, language: undefined }), /language/);
  assert.throws(load({ ...panel, source: 7 }), /source must be text/);
  assert.throws(load({ ...panel, source: undefined }), /source/);
  assert.throws(load({ ...panel, fill: "#ffffff" }), /plain label/);
  assert.throws(load({ ...panel, output: "" }), /Unsupported field/);
  assert.throws(load({ ...panel, type: "box" }), /not a code panel/);
  assert.throws(load({ ...panel, notes: "x" }), /cannot carry notes/);
});

test("size limits refuse the whole edit and never truncate", () => {
  const big = "x".repeat(maxCodeBytes - 2);
  const board = start();
  assert.equal(sourceOf(run(board, { type: "updateNode", id: "panel", patch: { source: big } })), big);
  assert.throws(() => run(board, { type: "updateNode", id: "panel", patch: { source: big + "y" } }), /128 KiB/);
  // Newlines cost two bytes once saved.
  assert.equal(codeBytes("\n"), 4);
  const full = run(board, { type: "updateNode", id: "panel", patch: { source: big } },
    ...[1, 2, 3].map(i => ({ type: "create" as const, node: { ...panel, id: "p" + i, source: big } })));
  assert.throws(() => run(full, { type: "create", node: { ...panel, id: "p4", source: "" } }), /512 KiB/);
  assert.equal(codeAllowance(full, "panel", false), maxCodeBytes);
  assert.equal(codeAllowance(full, "new", false), 0);
  const crowded = { nodes: [{ id: "panel", source: "" }], notes: "n".repeat(1024 * 1024 - 8192) };
  assert.ok(codeAllowance(crowded, "panel", true) < 8192);
  assert.equal(codeAllowance(crowded, "panel", false), maxCodeBytes);
});

test("canvas undo and redo never take typed code with them, and a deleted panel returns with its latest text", () => {
  const before = start();
  const moved = run(before, { type: "move", id: "panel", x: 0, y: 0 });
  const typed = run(moved, { type: "updateNode", id: "panel", patch: { source: source + "more" } });
  const undone = keepDocuments(before, typed);
  assert.equal(undone.nodes[0].x, 100);
  assert.equal(sourceOf(undone), source + "more");
  const deleted = run(typed, { type: "delete", id: "panel" });
  assert.equal(sourceOf(keepDocuments(typed, deleted)), source + "more");
});

test("each corner resizes against the opposite one, down to a usable minimum", () => {
  for (const corner of corners) {
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    const fixed = (box: { x: number; y: number; width: number; height: number }) =>
      [box.x + (west ? box.width : 0), box.y + (north ? box.height : 0)];
    const grown = resized(panel, { x: west ? -50 : 50, y: north ? -40 : 40 }, corner);
    assert.deepEqual([grown.width, grown.height], [490, 320], corner);
    assert.deepEqual(fixed(grown), fixed(panel), corner);
    const tiny = resized(panel, { x: west ? 999 : -999, y: north ? 999 : -999 }, corner);
    assert.deepEqual([tiny.width, tiny.height], [240, 120], corner);
    assert.deepEqual(fixed(tiny), fixed(panel), corner);
  }
});

function editing(doc: string, anchor: number, head = anchor, unit = "  ", readOnly = false) {
  let state = EditorState.create({ doc, selection: { anchor, head },
    extensions: [indentUnit.of(unit), EditorState.readOnly.of(readOnly)] });
  return { get state() { return state; }, dispatch(transaction: Transaction) { state = transaction.state; } };
}

test("Tab inserts to the next stop, indents selections, and leaves viewers alone", () => {
  const caret = editing("abc", 1);
  assert.ok(tab(caret));
  assert.equal(caret.state.doc.toString(), "a bc");
  const lines = editing("one\ntwo", 0, 7);
  tab(lines);
  assert.equal(lines.state.doc.toString(), "  one\n  two");
  shiftTab(lines);
  assert.equal(lines.state.doc.toString(), "one\ntwo");
  const tabs = editing("a", 0, 0, "\t");
  tab(tabs);
  assert.equal(tabs.state.doc.toString(), "\ta");
  for (const width of [2, 4, 8]) {
    const wide = editing("a", 1, 1, " ".repeat(width));
    tab(wide);
    assert.equal(wide.state.doc.toString(), "a" + " ".repeat(width - 1));
    const line = editing(" ".repeat(width * 2) + "a", 0, 0, " ".repeat(width));
    shiftTab(line);
    assert.equal(line.state.doc.toString(), " ".repeat(width) + "a");
  }
  assert.equal(tab(editing("a", 0, 0, "  ", true)), false);
});

test("Escape collapses extra carets before leaving", () => {
  let left = 0;
  const press = escape(() => { left++; });
  const view = editing("abc", 0) as unknown as EditorView;
  assert.ok(press(view));
  assert.equal(left, 1);
});

test("indentation and line endings follow the source", () => {
  assert.equal(lineSeparator("a\r\nb\r\n"), "\r\n");
  assert.equal(lineSeparator(source), "\n");
  for (const text of [source, "a\r\nb\r\n", "lone\rreturn\n", "\n\n"]) {
    const separator = lineSeparator(text);
    const state = EditorState.create({ doc: text, extensions: EditorState.lineSeparator.of(separator) });
    assert.equal(state.sliceDoc(), text);
  }
  assert.equal(indentation("x:\n\ty", 2), "\t");
  assert.equal(indentation("a\n\t\tdeep first", 8), "\t");
  assert.equal(indentation("def f():\n    pass", 2), "  ");
  assert.equal(indentation("a\n  spaces first\n\ttab", 4), "    ");
  assert.equal(indentation("", 8), "        ");
});

test("graph, SVG and Markdown keep code inert and say what a picture leaves out", async () => {
  const board = start();
  const graph = JSON.parse(exportGraph(board));
  assert.ok(validGraph(graph), JSON.stringify(validGraph.errors));
  assert.equal(graph.nodes[0].source, source);
  assert.equal(graph.nodes[0].language, "python");

  const long = run(board, { type: "updateNode", id: "panel",
    patch: { source: "<img src=x onerror=alert(1)>\nfetch('https://secret.example/?k=1')\n" + "line\n".repeat(40) } });
  const svg = await exportSvg(long);
  assert.match(svg, /&lt;img src=x/);
  assert.doesNotMatch(svg, /<img|secret\.example/);
  assert.match(svg, /… \d+ more lines/);
  assert.match(svg, /greet\.py/);

  assert.equal(withCodePanels("Notes", [{ ...panel, source: "a ``` b", language: "plain" }]),
    "Notes\n\n## greet.py (Plain text)\n\n````text\na ``` b\n````\n");
  assert.ok(withCodePanels("", [panel]).includes(source));
});

test("a conflicting cloud save keeps the typed source and its recovery journal", async () => {
  const board = start();
  const journal: unknown[] = [];
  const sync = cloudSync({
    board, persist: entry => journal.push(entry), online: () => true, loadImage: async () => new Blob(),
    service: { save: async () => { throw new BoardServiceError(409, "changed"); } } as never,
  });
  sync.start();
  sync.stage(run(board, { type: "updateNode", id: "panel", patch: { source: "newer typing" } }));
  await sync.retry();
  assert.equal(sync.snapshot().status, "Conflict");
  assert.equal(sourceOf(sync.snapshot().board), "newer typing");
  // More typing while conflicted is still journaled, never replaced.
  sync.stage(run(sync.snapshot().board, { type: "updateNode", id: "panel", patch: { source: "newest typing" } }));
  assert.equal(sourceOf((journal.at(-1) as { board: Board }).board), "newest typing");
  sync.stop();
});
