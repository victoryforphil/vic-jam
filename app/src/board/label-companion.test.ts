import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Ajv } from "ajv";
import { canvasPasteEdits, captureCanvasCopy } from "./canvas-clipboard.ts";
import { snapTarget } from "./connectors.ts";
import { drawingSources } from "./custom-drawings.ts";
import { exportGraph } from "./graph-export.ts";
import { groupBox, scaleEdits, scaleMembers } from "./group-resize.ts";
import { groupEdits, ungroupEdits } from "./groups.ts";
import { draftLabel, fixBlocker, fixEdits, followEdits, labelAppearanceEdits, labelFrame, labelIsOff, labelTextEdits,
  labelInk, movableEdits, recenterEdits, visibleLabel } from "./label-companion.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { snapScene } from "./move-snap.ts";
import { moveEdits, movingNodes, placementEdits } from "./sections.ts";
import { exportSvg } from "./svg-export.ts";

// Stands in for the DOM: narrower boxes need more lines.
const measure = (label: BoardNode) => 26 * Math.max(1, Math.ceil(label.label.length * 9 / label.width));
const host: BoardNode = { id: "host", type: "box", label: "Gateway service", x: 100, y: 100, width: 180, height: 100,
  fill: "#334155", marks: ["Bold"], fontSize: 20 };
const make = (nodes: BoardNode[], edges: Board["edges"] = []) => validateBoard({ ...createBoard(), nodes, edges });
const apply = (board: Board, edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const node = (board: Board, id: string) => board.nodes.find(item => item.id === id)!;
const companion = (board: Board, id = "host") => board.nodes.find(item => item.labelFor === id)!;
const movable = (board = make([host])) => apply(board, movableEdits(board, node(board, "host"), measure));

test("a label must sit in its shape's group and never orphan or double it", () => {
  const shape = { ...host, label: "", groupId: "g" };
  const label: BoardNode = { id: "label", type: "text", label: "Words", labelFor: "host", groupId: "g", x: 0, y: 0, width: 100, height: 26 };
  assert.equal(make([shape, label]).nodes.length, 2);
  assert.throws(() => make([label]), /names missing shape/);
  assert.throws(() => make([{ ...shape, type: "text", label: "Text", fill: undefined }, label]), /cannot label a text/);
  assert.throws(() => make([shape, label, { ...label, id: "other" }]), /more than one movable label/);
  assert.throws(() => make([shape, { ...label, groupId: undefined }]), /must share the group/);
  assert.throws(() => make([host, { ...label }]), /must share the group|both its own label/);
  assert.throws(() => make([{ ...shape, label: "Own" }, label]), /both its own label/);
  assert.throws(() => make([shape, { ...label, type: "box" }]), /only for text nodes/);
  assert.throws(() => make([shape, label, { ...host, id: "b", x: 400 }],
    [{ id: "e", from: "b", fromSide: "left", to: "label", toSide: "right", route: "bent", label: "" }]), /cannot attach to label/);
});

test("boards without movable labels are unchanged by validation", () => {
  const board = make([host]);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.equal("labelFor" in board.nodes[0], false);
});

test("Make movable and Fix label round trip in one step each", () => {
  const start = make([host, { ...host, id: "cover", x: 150 }]);
  const moved = movable(start);
  const label = companion(moved);
  assert.equal(node(moved, "host").label, "");
  assert.equal(label.label, host.label);
  assert.deepEqual([label.marks, label.fontSize, label.groupId], [host.marks, host.fontSize, node(moved, "host").groupId]);
  assert.deepEqual(moved.nodes.map(item => item.id), ["host", label.id, "cover"], "the words paint right above their shape");
  assert.equal(visibleLabel(moved.nodes, node(moved, "host")), host.label);
  const fixed = apply(moved, fixEdits(moved, label));
  assert.deepEqual(node(fixed, "host"), node(start, "host"));
  assert.equal(fixed.nodes.length, 2);
  assert.deepEqual(undoBatch(moved, start).nodes, start.nodes);
  assert.deepEqual(movableEdits(start, { ...host, label: "  " }, measure), []);
});

test("Fix label refuses anything a shape label cannot hold", () => {
  const label = companion(movable());
  assert.equal(fixBlocker(label), undefined);
  assert.equal(fixBlocker({ ...label, appearance: { opacity: 50 } }), undefined);
  assert.match(fixBlocker({ ...label, appearance: { background: "solid" } })!, /fill and outline/);
  assert.match(fixBlocker({ ...label, blocks: [{ line: 0, type: "bullet", level: 0 }] })!, /headings, lists and quotes/);
});

test("a first label is created with its group, and blank text removes it", () => {
  const empty = make([{ ...host, label: "" }]);
  const draft = draftLabel(node(empty, "host"), measure);
  assert.deepEqual(labelTextEdits(empty, draft, { label: "  " }, 26), []);
  assert.deepEqual(labelTextEdits(empty, draft, undefined, 26), []);
  const typed = apply(empty, labelTextEdits(empty, draft, { label: "Cache" }, 26));
  assert.equal(companion(typed).id, draft.id);
  assert.equal(companion(typed).groupId, node(typed, "host").groupId);
  const blank = apply(typed, labelTextEdits(typed, companion(typed), { label: "" }, 26));
  assert.deepEqual(blank.nodes.map(item => [item.id, item.groupId]), [["host", undefined]]);
});

test("a shape resize keeps the label's place, rewraps it and never scales its font", () => {
  const board = movable();
  const moved = apply(board, [{ type: "move", id: companion(board).id, x: companion(board).x + 45, y: companion(board).y - 25 }]);
  assert.equal(labelIsOff(node(moved, "host"), companion(moved), measure), true);
  const ids = new Set(moved.nodes.map(item => item.id));
  const box = groupBox(moved.nodes, ids)!;
  const placed = scaleMembers(moved.nodes, ids, box, { x: box.width, y: box.height }, "se", measure);
  const scaled = apply(moved, scaleEdits(moved, placed));
  const shape = node(scaled, "host"), label = companion(scaled), before = companion(moved);
  const offset = (words: BoardNode, around: BoardNode) =>
    [(words.x + words.width / 2 - around.x - around.width / 2) / around.width,
      (words.y + words.height / 2 - around.y - around.height / 2) / around.height];
  offset(label, shape).forEach((value, index) => assert.ok(Math.abs(value - offset(before, node(moved, "host"))[index]) < 0.02));
  assert.ok(label.width > before.width);
  assert.equal(label.fontSize, 20);
  const centered = apply(scaled, recenterEdits(shape, label, measure));
  assert.equal(labelIsOff(node(centered, "host"), companion(centered), measure), false);
  assert.deepEqual(recenterEdits(node(centered, "host"), companion(centered), measure), []);
  const grown = followEdits(moved.nodes, node(moved, "host"), { x: 100, y: 100, width: 360, height: 200 }, measure);
  assert.equal(grown.length, 1);
});

test("an icon's label hangs below it", () => {
  const icon: BoardNode = { id: "f", type: "symbol", symbol: "function", label: "", x: 0, y: 0, width: 54, height: 54 };
  const frame = labelFrame(icon, 26);
  assert.ok(frame.y >= icon.height - 2);
  assert.equal(frame.x + frame.width / 2, 27);
});

test("Group and Ungroup never split a shape from its label", () => {
  const board = movable(make([host, { ...host, id: "other", label: "Other", x: 400 }]));
  const pair = new Set(["host", companion(board).id]);
  assert.deepEqual(ungroupEdits(board.nodes, pair), []);
  const grouped = apply(board, groupEdits(board.nodes, new Set(["host", "other"])));
  assert.equal(new Set(grouped.nodes.map(item => item.groupId)).size, 1);
  assert.equal(grouped.nodes.length, 3);
  const loose = apply(grouped, ungroupEdits(grouped.nodes, new Set(grouped.nodes.map(item => item.id))));
  assert.equal(companion(loose).groupId, node(loose, "host").groupId);
  assert.equal(node(loose, "other").groupId, undefined);
});

test("delete, copy and paste never orphan or share a label", () => {
  const board = movable(make([host, { ...host, id: "b", x: 400 }],
    [{ id: "e", from: "host", fromSide: "right", to: "b", toSide: "left", route: "bent", label: "" }]));
  const label = companion(board);
  assert.deepEqual(apply(board, [{ type: "delete", id: "host" }]).nodes.map(item => item.id), ["b"]);
  const alone = apply(board, [{ type: "delete", id: label.id }]);
  assert.equal(node(alone, "host").groupId, undefined);
  const copy = captureCanvasCopy(board, new Set(["host"]))!;
  const paste = canvasPasteEdits(copy, { x: 900, y: 900 });
  const pasted = apply(board, paste.edits);
  const labels = pasted.nodes.filter(item => item.labelFor);
  assert.equal(labels.length, 2);
  assert.notEqual(labels[0].labelFor, labels[1].labelFor);
  assert.notEqual(labels[0].groupId, labels[1].groupId);
});

test("a label keeps its shape's section", () => {
  const board = movable();
  const section: BoardNode = { id: "s", type: "section", label: "Flow", x: 0, y: 0, width: 600, height: 400 };
  const framed = apply(board, placementEdits(board, section));
  assert.equal(companion(framed).parentId, "s");
  assert.equal(node(framed, "host").parentId, "s");
  const label = companion(framed);
  const out = apply(framed, moveEdits(framed, new Set([label.id]), { x: 2000, y: 0 }));
  assert.equal(companion(out).parentId, "s");
  assert.deepEqual([...movingNodes(framed, new Set(["host"]))].sort(), ["host", label.id].sort());
});

test("connectors, snap guides and custom drawings see one shape", () => {
  const board = movable();
  const label = companion(board);
  const away = apply(board, [{ type: "move", id: label.id, x: 900, y: 900 }]);
  const point = { x: companion(away).x + 10, y: companion(away).y + 10 };
  assert.equal(snapTarget(away.nodes, undefined, point, 1), undefined);
    // A pair alone is one box, which is not a drawing. In a larger group its words count as the box's own.
  assert.deepEqual(drawingSources(board.nodes, new Set(["host", label.id])), []);
  const both = movable(make([host, { ...host, id: "other", label: "Other", x: 400 }]));
  const grouped = apply(both, groupEdits(both.nodes, new Set(["host", "other"])));
  // Dragging one shape aligns to the other shape, not to its loose words.
  assert.deepEqual(snapScene(both.nodes, new Set(["other"]))!.still.map(item => item.id), ["host"]);
  const parts = drawingSources(grouped.nodes, new Set(grouped.nodes.map(item => item.id)));
  assert.deepEqual(parts.map(item => [item.id, item.label]), [["host", host.label], ["other", "Other"]]);
});

test("appearance on a shape paints no box behind its words", () => {
  const board = movable();
  const label = companion(board);
  const edits = labelAppearanceEdits(board.nodes, new Set(["host", label.id]), { background: "solid", backgroundColor: "#ff0000", opacity: 50 });
  const styled = apply(board, edits);
  assert.deepEqual(companion(styled).appearance, { opacity: 50 });
  assert.equal(node(styled, "host").appearance?.backgroundColor, "#ff0000");
});

test("exports carry the words once and name their shape", async () => {
  const board = movable();
  const svg = await exportSvg(board);
  assert.equal(svg.split("Gateway").length, 2);
  const graph = JSON.parse(exportGraph(board));
  const schema = JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8"));
  assert.equal(new Ajv().validate(schema, graph), true);
  assert.equal(graph.nodes.find((item: BoardNode) => item.labelFor)?.labelFor, "host");
});

test("an exported icon or list label stays readable", async () => {
  const icon: BoardNode = { id: "f", type: "symbol", symbol: "function", label: "Resize", fill: "#334155", x: 400, y: 0, width: 54, height: 54 };
  let board = make([host, icon]);
  board = apply(board, movableEdits(board, node(board, "f"), measure));
  board = movable(board);
  board = apply(board, [{ type: "updateNode", id: companion(board).id, patch: { blocks: [{ line: 0, type: "bullet", level: 0 }] } }]);
  const svg = await exportSvg(board);
  const words = (id: string) => svg.slice(svg.indexOf(`id="node-${id}"`)).split("</g>")[0];
  assert.match(words(companion(board).id), /fill="#fff"/);
  assert.doesNotMatch(words(companion(board, "f").id), /<text[^>]*fill="#fff"/);
});

test("a label dragged off a dark shape takes the paper's ink", async () => {
  const board = movable();
  const label = companion(board), shape = node(board, "host");
  assert.equal(labelInk(label, shape, "#ffffff"), "#fff");
  assert.equal(labelInk({ ...label, y: label.y - 200 }, shape, "#ffffff"), "var(--ink)");
  const off = apply(board, [{ type: "move", id: label.id, x: label.x, y: label.y - 200 }]);
  assert.match((await exportSvg(off)).split(`id="node-${label.id}"`)[1], /<text[^>]*fill="#000"/);
});
