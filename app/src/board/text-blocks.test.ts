import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { EditorState, TextSelection } from "prosemirror-state";
import { canvasPasteEdits, captureCanvasCopy } from "./canvas-clipboard.ts";
import { readGraph } from "./graph-export.ts";
import { finishLabel, startLabel } from "./label-state.ts";
import { applyBatch, createBoard, typefaces, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { exportSvg } from "./svg-export.ts";
import { backspaceLine, pasteText, selectionKind, shiftList, splitLine, toggleBlock } from "./text-editing.ts";
import { fromMarkdown, lineKinds, listNumbers, toMarkdown } from "./text-blocks.ts";

const text: BoardNode = {
  id: "note", type: "text", x: 0, y: 0, width: 260, height: 160,
  label: "Plan\nShip it\nfirst\nnested\nsecond\nA quote",
  blocks: [{ line: 0, type: "heading", level: 1 }, { line: 2, type: "bullet", level: 0 }, { line: 3, type: "bullet", level: 1 },
    { line: 4, type: "number", level: 0 }, { line: 5, type: "quote" }],
};
const boardWith = (...nodes: BoardNode[]) => validateBoard({ ...createBoard("Synthetic"), nodes });
const apply = (board: Board, edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });

test("text structure is additive: old boards stay as they are and the stored face is unchanged", () => {
  assert.deepEqual(typefaces, ["Simple", "Bookish", "Technical", "Scribbled", "Handwritten"]);
  const old = boardWith({ ...text, blocks: undefined, typeface: "Scribbled" });
  assert.equal(old.nodes[0].typeface, "Scribbled");
  assert.equal("blocks" in old.nodes[0], false);
  const board = boardWith({ ...text, typeface: "Handwritten" });
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.deepEqual(board.nodes[0].blocks, text.blocks);
});

test("validation rejects malformed or misplaced block records", () => {
  const bad: unknown[] = [[], [{ line: 9, type: "heading", level: 1 }], [{ line: 0, type: "heading", level: 4 }],
    [{ line: 0, type: "bullet", level: 4 }], [{ line: 0, type: "quote", level: 1 }], [{ line: 0, type: "table" }],
    [{ line: 1, type: "quote" }, { line: 1, type: "quote" }], [{ line: 1, type: "quote" }, { line: 0, type: "quote" }],
    [{ line: 0, type: "heading", level: 1, extra: true }], [{ line: 0.5, type: "quote" }], "heading", [null]];
  for (const blocks of bad) assert.throws(() => boardWith({ ...text, blocks } as BoardNode), /blocks/);
  assert.throws(() => boardWith({ ...text, id: "box", type: "box", blocks: [{ line: 0, type: "quote" }] }), /standalone text/);
  assert.throws(() => boardWith({ ...text, label: "x".repeat(16_385), blocks: undefined }), /16384/);
});

test("a plain label edit replaces the structure, and one update edit keeps it with the new text", () => {
  const board = boardWith(text);
  assert.equal(apply(board, [{ type: "label", id: "note", label: "Just text" }]).nodes[0].blocks, undefined);
  const next = apply(board, [{ type: "updateNode", id: "note", patch: { label: "A\nB", blocks: [{ line: 1, type: "quote" }] } }]);
  assert.equal(next.nodes[0].blocks?.[0].line, 1);
  // A structure that no longer matches the lines refuses the whole batch.
  assert.throws(() => apply(board, [{ type: "move", id: "note", x: 9, y: 9 },
    { type: "updateNode", id: "note", patch: { label: "one line" } }]), /blocks/);
  assert.equal(board.nodes[0].x, 0);
  assert.deepEqual(undoBatch(next, board).nodes, board.nodes);
});

test("numbering continues a list, restarts after interruptions and keeps depth", () => {
  const kinds = lineKinds("a\nb\nc\nd\ne\nf\ng\nh", [
    { line: 0, type: "number", level: 0 }, { line: 1, type: "number", level: 0 }, { line: 2, type: "number", level: 1 },
    { line: 3, type: "number", level: 1 }, { line: 4, type: "number", level: 0 }, { line: 5, type: "bullet", level: 0 },
    { line: 6, type: "number", level: 0 },
  ]);
  assert.deepEqual(listNumbers(kinds), [1, 2, 1, 2, 3, undefined, 1, undefined]);
});

test("Markdown converts to structure and back, and plain text stays literal", () => {
  const label = fromMarkdown("# Title\nSome **bold**, *soft*, ~~old~~ and `code` with [docs](https://example.org/a) snake_case\n- one\n  - two\n1. first\n> quoted\n\\# not a heading")!;
  assert.deepEqual(label.blocks?.map(block => [block.line, block.type, block.level]),
    [[0, "heading", 1], [2, "bullet", 0], [3, "bullet", 1], [4, "number", 0], [5, "quote", undefined]]);
  assert.match(label.label, /^Title\nSome bold, soft, old and code with docs snake_case\none\ntwo\nfirst\nquoted\n# not a heading$/);
  assert.ok(label.runs?.some(run => run.marks?.includes("Bold") && run.text === "bold"));
  assert.ok(label.runs?.some(run => run.href === "https://example.org/a" && run.text === "docs"));
  assert.ok(label.runs?.some(run => run.code && run.text === "code"));
  const again = fromMarkdown(toMarkdown(label))!;
  assert.deepEqual(again.blocks, label.blocks);
  assert.equal(again.label, label.label);
  assert.equal(fromMarkdown("plain words\nacross lines"), undefined);
  assert.equal(fromMarkdown("2 * 3 * 4 and a_b_c"), undefined);
  // Unsafe link targets and raw HTML are never interpreted.
  const unsafe = fromMarkdown("[x](javascript:alert(1)) <img src=x onerror=1> **b**")!;
  assert.ok(!unsafe.runs?.some(run => run.href));
  assert.match(unsafe.label, /<img src=x onerror=1>/);
  assert.ok(validateBoard({ ...boardWith(), nodes: [{ ...text, ...label, blocks: label.blocks }] }));
});

test("editor commands: shortcuts, Enter, indent, backspace and undo-safe round trips", () => {
  let state = startLabel({ label: "Item\nNext" }, true);
  const at = (line: number) => state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(state.doc.child(0).nodeSize * line + 1 + (line ? 0 : 0)))));
  state = state.apply(toggleBlock(at(0), "bullet"));
  assert.deepEqual(selectionKind(state), { type: "bullet", level: 0 });
  state = state.apply(toggleBlock(state, "bullet"));
  assert.equal(selectionKind(state), undefined);
  state = state.apply(toggleBlock(state, "heading", 2));
  const labeled = finishLabel(state);
  assert.deepEqual(labeled.blocks, [{ line: 0, type: "heading", level: 2 }]);
  assert.equal(labeled.label, "Item\nNext");

  // Enter continues a list, an empty item ends it, and a heading is followed by a paragraph.
  let list = startLabel({ label: "one", blocks: [{ line: 0, type: "bullet", level: 0 }] }, true);
  list = list.apply(list.tr.setSelection(TextSelection.atEnd(list.doc)));
  list = list.apply(splitLine(list));
  assert.deepEqual(finishLabel(list).blocks, [{ line: 0, type: "bullet", level: 0 }, { line: 1, type: "bullet", level: 0 }]);
  assert.equal(shiftList(list, 1) !== null, true);
  list = list.apply(shiftList(list, 1)!);
  assert.equal(selectionKind(list)?.level, 1);
  list = list.apply(splitLine(list));
  assert.equal(finishLabel(list).blocks?.at(-1)?.level, 0, "an empty nested item steps out one level");
  list = list.apply(splitLine(list));
  assert.equal(finishLabel(list).blocks?.length, 1, "an empty item ends the list");
  const heading = startLabel({ label: "Big", blocks: [{ line: 0, type: "heading", level: 1 }] }, true);
  const after = heading.apply(heading.tr.setSelection(TextSelection.atEnd(heading.doc)));
  assert.deepEqual(finishLabel(after.apply(splitLine(after))).blocks, [{ line: 0, type: "heading", level: 1 }]);
  const backspaced = after.apply(after.tr.setSelection(TextSelection.atStart(after.doc)));
  assert.equal(finishLabel(backspaced.apply(backspaceLine(backspaced)!)).blocks, undefined);
  assert.equal(shiftList(startLabel({ label: "p" }, true), 1), null);
});

test("pasted Markdown converts, and the literal paste keeps every character", () => {
  const start = startLabel({ label: "" }, true);
  const empty = start.apply(start.tr.setSelection(TextSelection.atStart(start.doc)));
  const pasted = empty.apply(pasteText(empty, "## Notes\n- a\n- **b**", false));
  const converted = finishLabel(pasted);
  assert.equal(converted.label, "Notes\na\nb");
  assert.deepEqual(converted.blocks?.map(block => block.type), ["heading", "bullet", "bullet"]);
  const literal = finishLabel(empty.apply(pasteText(empty, "## Notes\n- a", true)));
  assert.equal(literal.label, "## Notes\n- a");
  assert.equal(literal.blocks, undefined);
  assert.equal(EditorState.create({ doc: pasted.doc }).doc.childCount, 3);
});

test("copies, duplicates and cross-board pastes keep the structure and typeface", () => {
  const board = boardWith({ ...text, typeface: "Handwritten", appearance: { background: "solid", backgroundColor: "#8a96a8", backgroundAlpha: 18 } });
  const copy = captureCanvasCopy(board, new Set(["note"]))!;
  const { edits } = canvasPasteEdits(copy, { x: 400, y: 300 });
  const next = apply(board, edits);
  assert.equal(next.nodes.length, 2);
  assert.deepEqual(next.nodes[1].blocks, text.blocks);
  assert.equal(next.nodes[1].typeface, "Handwritten");
  assert.deepEqual(next.nodes[1].appearance, board.nodes[0].appearance);
  assert.deepEqual(readGraph(next).nodes[0].blocks, text.blocks);
  const valid = new Ajv().compile(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  assert.equal(valid(readGraph(next)), true, JSON.stringify(valid.errors));
  const graph = structuredClone(readGraph(next));
  graph.nodes[0].blocks![0] = { line: 0, type: "quote", level: 1 } as never;
  assert.equal(valid(graph), false);
  graph.nodes[0].blocks![0] = { line: 0, type: "heading" } as never;
  assert.equal(valid(graph), false);
  assert.equal(readGraph(next).nodes[0].label, text.label);
});

test("SVG shows the lines of a structured box with escaped text, markers and shading", async () => {
  const board = boardWith({ ...text, label: "<b>Plan</b> & more\nfirst\nsecond\nquote", blocks: [
    { line: 0, type: "heading", level: 1 }, { line: 1, type: "bullet", level: 0 }, { line: 2, type: "number", level: 0 }, { line: 3, type: "quote" }],
  typeface: "Handwritten", appearance: { background: "solid", backgroundColor: "#8a96a8", backgroundAlpha: 18 } });
  const svg = await exportSvg(board);
  assert.match(svg, />&lt;b&gt;Plan&lt;\/b&gt; &amp; /);
  assert.doesNotMatch(svg, /<b>/);
  assert.match(svg, /font-family="Patrick Hand, cursive"/);
  assert.match(svg, /font-size="25\.6"/);
  assert.match(svg, /font-family="Patrick Hand, cursive">•<\/text>/);
  assert.match(svg, />1\.<\/text>/);
  assert.match(svg, /fill="#8a96a8"[^>]*fill-opacity="0\.18"|fill-opacity="0\.18"/);
  assert.match(svg, /fill-opacity="0\.38"/);
  // A box without structure exports exactly as before.
  const plain = await exportSvg(boardWith({ ...text, label: "Plain", blocks: undefined }));
  assert.doesNotMatch(plain, /fill-opacity="0\.38"/);
});
