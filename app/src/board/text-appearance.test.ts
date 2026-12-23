import assert from "node:assert/strict";
import test from "node:test";
import { canvasPasteEdits, captureCanvasCopy, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { captureDrawing } from "./custom-drawings.ts";
import { createBoardFiles } from "./files.ts";
import { applyBatch, createBoard, maxTextLength, undoBatch, validateBoard, type Board, type BoardNode, type Edit, type Label } from "./model.ts";
import { appearanceEdits, appearanceFor, appearanceInk, previewAppearance, shapePaint } from "./shape-appearance.ts";
import { exportSvg, sectionExportFrame } from "./svg-export.ts";
import { draftText, textEdits } from "./text-box.ts";

const box: BoardNode = { id: "box", type: "box", x: 0, y: 0, width: 120, height: 80, label: "Signal", fill: "#335577" };
const section: BoardNode = { ...box, id: "section", type: "section", width: 390, height: 220, label: "Example" };
const path: BoardNode = { ...box, id: "path", type: "path", path: { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } };
const label: Label = { label: "Heading\nA very long line with words", runs: [
  { text: "Heading\n", marks: ["Bold"], fontSize: 20 },
  { text: "A very long line with words", marks: ["Italic"], href: "https://example.org/" },
] };
const apply = (board: Board, edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const boardWith = (...nodes: BoardNode[]) => validateBoard({ ...createBoard("Synthetic"), nodes });

test("appearance previews are isolated and a mixed selection applies only compatible dirty fields in one edit", () => {
  const ellipse: BoardNode = { ...box, id: "ellipse", type: "ellipse", appearance: { opacity: 80, frame: "dashed", backgroundColor: "#112233" } };
  const board = boardWith(section, box, ellipse, path);
  const changes = { opacity: 32, background: "none", frameWidth: 8 } as const;
  const preview = previewAppearance(box, changes);
  assert.deepEqual(preview.appearance, changes);
  assert.equal(board.nodes[1].appearance, undefined);
  const edits = appearanceEdits(board.nodes, changes);
  const next = apply(board, edits);
  assert.equal(next.revision, board.revision + 1);
  assert.deepEqual(next.nodes[0], board.nodes[0]);
  assert.deepEqual(next.nodes[1], preview);
  assert.deepEqual(next.nodes[2].appearance, { ...ellipse.appearance, ...changes });
  assert.deepEqual(next.nodes[3].appearance, { opacity: 32, frameWidth: 8 });
  assert.equal(shapePaint(next.nodes[3], "unused", "#414e5b").fill, "none");
  assert.equal(next.nodes[1].fill, box.fill);
  assert.deepEqual(appearanceEdits(next.nodes, changes), []);
  assert.deepEqual(appearanceEdits([box], { opacity: 100, frame: "solid", frameWidth: 2, backgroundColor: "#335577" }), []);
  const undone = undoBatch(next, board);
  assert.deepEqual(undone.nodes, board.nodes);
  assert.deepEqual(apply(undone, edits).nodes, next.nodes);
  assert.equal(appearanceInk(preview, "#151515"), "#fff");
  assert.equal(appearanceInk({ ...box, appearance: { backgroundAlpha: 10 } }, "#ffffff"), "#000");
});

test("choosing a color reveals a hidden fill or outline only on the nodes that need it, and never touches other fields", () => {
  const hidden: BoardNode = { ...box, id: "hidden", appearance: { background: "none", frame: "none", opacity: 40, frameWidth: 6 } };
  const shown: BoardNode = { ...box, id: "shown", appearance: { background: "hatch", frame: "dashed", backgroundColor: "#111111" } };
  const edits = appearanceEdits([hidden, shown], { backgroundColor: "#abcdef", frameColor: "#123456" }, true);
  assert.deepEqual(edits.map(edit => edit.type === "updateNode" && edit.patch.appearance), [
    { background: "solid", frame: "solid", opacity: 40, frameWidth: 6, backgroundColor: "#abcdef", frameColor: "#123456" },
    { background: "hatch", frame: "dashed", backgroundColor: "#abcdef", frameColor: "#123456" },
  ]);
  const plain = appearanceEdits([hidden], { backgroundColor: "#abcdef" });
  assert.deepEqual(plain[0].type === "updateNode" && plain[0].patch.appearance, { ...hidden.appearance, backgroundColor: "#abcdef" });
  assert.equal(previewAppearance(hidden, { frameColor: "#123456" }, true).appearance?.frame, "solid");
  // A pick that matches what a node already shows (ignoring case) writes nothing for it.
  assert.deepEqual(appearanceEdits([shown], { backgroundColor: "#111111", frame: "dashed" }, true), []);
});

test("strict validation rejects malformed appearances and text without applying the batch", () => {
  const board = boardWith(box, section, path);
  for (const appearance of [{ opacity: -1 }, { opacity: 100.5 }, { backgroundAlpha: 101 }, { frameWidth: 0 },
    { frame: "double" }, { backgroundColor: "url(#paint)" }, { frameColor: "#1234" }, { extra: true }, []]) {
    assert.throws(() => validateBoard({ ...board, nodes: [{ ...box, appearance }] }), /appearance/);
  }
  assert.throws(() => apply(board, [
    { type: "move", id: box.id, x: 99, y: 42 },
    { type: "updateNode", id: path.id, patch: { appearance: { background: "solid" } } },
  ]), /incompatible/);
  assert.equal(board.nodes[0].x, 0);
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...section, appearance: { opacity: 50 } }] }), /only for drawable/);
  const draft = draftText({ x: 20, y: 20 });
  for (const fields of [{ label: " " }, { label: "x".repeat(maxTextLength + 1) }, { label: "ok\u0000" },
    { label: "ok", fill: "#ffffff" }, { label: "ok", width: 0 }, { label: "ok", runs: [{ text: "different" }] }]) {
    assert.throws(() => validateBoard({ ...board, nodes: [{ ...draft, ...fields }] }));
  }
});

test("standalone placement and later edits are atomic and survive portable files, local reload and clipboard", async () => {
  const board = boardWith(section);
  const draft = draftText({ x: 15, y: 16 }, 140);
  assert.deepEqual(textEdits(board, draft, undefined, 36), []);
  assert.deepEqual(textEdits(board, draft, { label: "\n " }, 36), []);
  const placed = apply(board, textEdits(board, draft, label, 102));
  const node = placed.nodes.at(-1)!;
  assert.deepEqual(node, { ...draft, ...label, height: 102, parentId: section.id });
  assert.equal(appearanceFor(node).frame, "none");
  assert.equal(appearanceFor(node).background, "none");
  assert.deepEqual(undoBatch(placed, board).nodes, board.nodes);
  const edits = textEdits(placed, node, { label: "Edited\nText", typeface: "Bookish" }, 66);
  const edited = apply(placed, edits);
  assert.deepEqual(undoBatch(edited, placed).nodes, placed.nodes);
  assert.deepEqual(apply(undoBatch(edited, placed), edits).nodes, edited.nodes);

  const styled = apply(placed, appearanceEdits([node], { opacity: 65, background: "hatch", frame: "dotted" }));
  const memory = new Map<string, string>();
  const storage = { getItem: (id: string) => memory.get(id) ?? null, setItem: (id: string, data: string) => { memory.set(id, data); },
    removeItem: (id: string) => { memory.delete(id); } };
  const files = createBoardFiles(validateBoard, storage);
  await files.save(styled);
  assert.deepEqual(createBoardFiles(validateBoard, storage).load(), styled);
  assert.deepEqual(await createBoardFiles(validateBoard, { ...storage, getItem: () => null }).open(
    new File([files.serialize(styled)], "synthetic.vicjam.json")), styled);

  const copy = captureCanvasCopy(styled, new Set([draft.id]))!;
  rememberCanvasCopy(copy);
  for (const target of [styled, boardWith()]) {
    const transfer = readCanvasCopy(copy.text, target.id, copy)!;
    assert.ok("copy" in transfer);
    const pasted = apply(target, canvasPasteEdits(transfer.copy, { x: 480, y: 530 }).edits).nodes.at(-1)!;
    assert.notEqual(pasted.id, node.id);
    assert.equal(pasted.width, node.width);
    assert.equal(pasted.height, node.height);
    assert.equal(pasted.label, label.label);
    assert.deepEqual(pasted.appearance, styled.nodes.at(-1)!.appearance);
    assert.deepEqual(pasted.runs, target === styled ? label.runs : label.runs!.map(({ href, ...run }) => run));
  }
});

test("SVG groups opacity and paint, preserves wrapped rich text and expands the section crop for edge strokes", async () => {
  const text: BoardNode = { ...draftText({ x: 100, y: 30 }, 112), ...label, id: "text", height: 140, parentId: section.id };
  const styled: BoardNode = { ...box, id: "styled", parentId: section.id, x: 20, appearance: {
    opacity: 45, background: "none", frame: "dotted", frameWidth: 16, frameColor: "#0088aa",
  } };
  const board = boardWith(section, { ...box, parentId: section.id }, styled, text);
  const svg = await exportSvg(board, section.id);
  assert.match(svg, /id="node-box".*fill="#335577"/);
  assert.match(svg, /id="node-styled" opacity="0.45"><rect.*fill="none" stroke="#0088aa" stroke-width="16" stroke-dasharray="0 40".*<text.*Signal.*<\/g>/);
  const group = svg.split('\n').find(line => line.startsWith('<g id="node-text"'))!;
  assert.match(group, /fill="none" stroke="none"/);
  assert.match(group, /text-anchor="start"/);
  assert.match(group, /font-weight="700".*Heading/);
  assert.match(group, /font-style="italic".*text-decoration="underline"/);
  assert.ok(group.match(/<tspan x="111" y=/g)!.length >= 3, group);
  assert.doesNotMatch(group, /https?:/);
  assert.deepEqual(sectionExportFrame(board, section), { x: 0, y: -8, width: 390, height: 228 });

  const drawing = captureDrawing([styled], "Trace");
  assert.ok(drawing.parts[0].appearance);
  assert.match(drawing.svg, /<g opacity="0.45">.*stroke-dasharray="0 40"/);
  assert.deepEqual(validateBoard({ ...board, customDrawings: [drawing] }).customDrawings, JSON.parse(JSON.stringify([drawing])));
});
