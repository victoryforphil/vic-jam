import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { redo, undo } from "prosemirror-history";
import { TextSelection, type EditorState, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { canvasPasteEdits, captureCanvasCopy } from "./canvas-clipboard.ts";
import { readGraph } from "./graph-export.ts";
import { grownY } from "./label-companion.ts";
import { finishLabel, startLabel } from "./label-state.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { exportSvg } from "./svg-export.ts";
import { backspaceLine, checkSelected, checkTask, inputRules, pasteText, splitLine, toggleBlock } from "./text-editing.ts";
import { fromMarkdown, toMarkdown, toggleTask } from "./text-blocks.ts";

const source = "Plan\n- [ ] Buy **rivets**\n  - [x] Cut spar\n- [X] Glue\n- plain";
const parsed = fromMarkdown(source)!;
const text: BoardNode = { id: "note", type: "text", x: 0, y: 0, width: 260, height: 140, ...parsed };
const boardWith = (...nodes: BoardNode[]) => validateBoard({ ...createBoard("Synthetic"), nodes });
const apply = (board: Board, edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const caret = (state: EditorState, line: number, end = true) => {
  let pos = 0;
  for (let index = 0; index < line; index++) pos += state.doc.child(index).nodeSize;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos + 1 + (end ? state.doc.child(line).content.size : 0))));
};
const tasks = (state: EditorState) => finishLabel(state).blocks?.map(block => [block.line, block.type, !!block.checked]);

test("task Markdown reads into lines and writes back, with styles and neighbors intact", () => {
  assert.equal(parsed.label, "Plan\nBuy rivets\nCut spar\nGlue\nplain");
  assert.deepEqual(parsed.blocks, [{ line: 1, type: "task", level: 0 }, { line: 2, type: "task", level: 1, checked: true },
    { line: 3, type: "task", level: 0, checked: true }, { line: 4, type: "bullet", level: 0 }]);
  assert.deepEqual(parsed.runs?.find(run => run.text.startsWith("rivets"))?.marks, ["Bold"]);
  assert.equal(toMarkdown(parsed), source.replace("[X]", "[x]"));
  assert.deepEqual(fromMarkdown("- [ ]")?.blocks, [{ line: 0, type: "task", level: 0 }]);
  // A backslash, or no space after the box, keeps the words literal.
  assert.equal(fromMarkdown("- \\[ \\] literal")?.label, "[ ] literal");
  assert.deepEqual(fromMarkdown("- [x]y")?.blocks, [{ line: 0, type: "bullet", level: 0 }]);
  assert.equal(fromMarkdown(toMarkdown({ label: "[ ] literal", blocks: [{ line: 0, type: "bullet", level: 0 }] }))?.label, "[ ] literal");
});

test("saved boards keep task state through reload, toggle and undo, copy and graph data", () => {
  const board = boardWith(text);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  const toggle: Edit[] = [{ type: "updateNode", id: "note", patch: { blocks: toggleTask(board.nodes[0].blocks!, 1) } }];
  const next = apply(board, toggle);
  assert.deepEqual(next.nodes[0].blocks?.[0], { line: 1, type: "task", level: 0, checked: true });
  assert.deepEqual(next.nodes[0].blocks?.slice(1), board.nodes[0].blocks?.slice(1));
  assert.equal(next.nodes[0].label, board.nodes[0].label);
  assert.deepEqual(next.nodes[0].runs, board.nodes[0].runs);
  assert.deepEqual(undoBatch(next, board).nodes, board.nodes);
  assert.deepEqual(toggleTask(next.nodes[0].blocks!, 1), board.nodes[0].blocks);

  const copied = apply(next, canvasPasteEdits(captureCanvasCopy(next, new Set(["note"]))!, { x: 400, y: 0 }).edits);
  assert.deepEqual(copied.nodes[1].blocks, next.nodes[0].blocks);
  const valid = new Ajv().compile(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  assert.deepEqual(readGraph(next).nodes[0].blocks, next.nodes[0].blocks);
  assert.equal(valid(readGraph(next)), true, JSON.stringify(valid.errors));
  const bad = structuredClone(readGraph(next));
  bad.nodes[0].blocks![3] = { line: 4, type: "bullet", level: 0, checked: true };
  assert.equal(valid(bad), false);
  for (const block of [{ line: 0, type: "bullet", level: 0, checked: true }, { line: 0, type: "task", level: 0, checked: "yes" }]) {
    assert.throws(() => boardWith({ ...text, blocks: [block as never] }), /checked/);
  }
  assert.deepEqual(boardWith({ ...text, blocks: [{ line: 0, type: "task", level: 0, checked: false as never }] }).nodes[0].blocks,
    [{ line: 0, type: "task", level: 0 }]);
});

test("typing, Enter, the list control and checking work with editor undo", () => {
  const rules = inputRules();
  function type(state: EditorState, typed: string) {
    let next = state;
    const view = { get state() { return next; }, dispatch(tr: Transaction) { next = next.apply(tr); } } as unknown as EditorView;
    for (const char of typed) {
      const { from, to } = next.selection;
      if (!rules.props.handleTextInput!.call(rules, view, from, to, char, () => next.tr)) view.dispatch(next.tr.insertText(char));
    }
    return next;
  }
  const start = () => caret(startLabel({ label: "" }, true), 0);
  assert.deepEqual(tasks(type(start(), "- [ ] Task")), [[0, "task", false]]);
  for (const mark of ["x", "X"]) assert.deepEqual(tasks(type(start(), `- [${mark}] Done`)), [[0, "task", true]]);
  assert.equal(finishLabel(type(start(), "- [ ] Task")).label, "Task");
  assert.equal(finishLabel(type(start(), "[ ] no dash")).label, "[ ] no dash");

  for (const more of ["- [x] Done", "[x] Done"]) {
    const first = type(start(), "- [ ] Task");
    const both = type(first.apply(splitLine(first)), more);
    assert.deepEqual(tasks(both), [[0, "task", false], [1, "task", true]]);
    assert.equal(finishLabel(both).label, "Task\nDone");
  }

  let state = type(start(), "- [x] Done");
  state = state.apply(splitLine(state));
  assert.deepEqual(tasks(state), [[0, "task", true], [1, "task", false]], "Enter continues with an unchecked task");
  state = state.apply(splitLine(state));
  assert.deepEqual(tasks(state), [[0, "task", true]], "Enter on an empty task returns to plain text");
  const above = caret(type(start(), "- [x] Done"), 0, false);
  assert.deepEqual(tasks(above.apply(splitLine(above))), [[0, "task", false], [1, "task", true]], "the check stays with its words");
  const first = caret(type(start(), "- [ ] a"), 0, false);
  assert.equal(finishLabel(first.apply(backspaceLine(first)!)).blocks, undefined);

  let lines = caret(startLabel({ label: "one\ntwo" }, true), 0);
  lines = lines.apply(toggleBlock(lines, "task"));
  assert.deepEqual(tasks(lines), [[0, "task", false]]);
  const checked = lines.apply(checkTask(lines, 0)!);
  assert.deepEqual(tasks(checked), [[0, "task", true]]);
  assert.equal(finishLabel(checked).label, "one\ntwo");
  let history = checked;
  undo(history, tr => { history = history.apply(tr); });
  assert.deepEqual(tasks(history), [[0, "task", false]]);
  redo(history, tr => { history = history.apply(tr); });
  assert.deepEqual(tasks(history), [[0, "task", true]]);
  assert.deepEqual(tasks(checked.apply(checkSelected(checked)!)), [[0, "task", false]]);
  assert.equal(checkSelected(caret(checked, 1)), null);
  // Converting a mixed selection keeps finished tasks finished.
  const all = checked.apply(checked.tr.setSelection(TextSelection.create(checked.doc, 1, checked.doc.content.size - 1)));
  assert.deepEqual(tasks(all.apply(toggleBlock(all, "task"))), [[0, "task", true], [1, "task", false]]);

  const empty = start();
  const pasted = empty.apply(pasteText(empty, source, false));
  assert.deepEqual(finishLabel(pasted).blocks, parsed.blocks);
});

test("SVG, which PNG is drawn from, shows each box and checks only the finished ones", async () => {
  const svg = await exportSvg(boardWith(text));
  assert.equal(svg.match(/<rect [^>]*rx="2\.4" fill="none"/g)?.length, 3);
  assert.equal(svg.match(/<path d="M[^"]+L[^"]+L[^"]+" fill="none" stroke="[^"]+" stroke-width="1\.92"/g)?.length, 2);
  assert.doesNotMatch(svg, /\[[ xX]\]/);
});

test("a growing movable label keeps its center, unless it hangs from its top", () => {
  const box: BoardNode = { id: "box", type: "box", x: 0, y: 0, width: 200, height: 120, label: "" };
  assert.equal(grownY(box, { y: 42, height: 36 }, 96), 12);
});
