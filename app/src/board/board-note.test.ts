import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { alignEdits } from "./align.ts";
import { fitNote, noteSize, noteTitle, noteViewPatch, pinHost, type NoteView } from "./board-note.ts";
import { canvasPasteEdits, captureCanvasCopy } from "./canvas-clipboard.ts";
import { portableCanvasCopy } from "./canvas-transfer.ts";
import { exportGraph, readGraph } from "./graph-export.ts";
import { groupEdits } from "./groups.ts";
import { scaleEdits, scaleMembers, type Rect } from "./group-resize.ts";
import { withNotes } from "./markdown-export.ts";
import { applyBatch, createBoard, keepDocuments, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { resized } from "./resize.ts";
import { moveEdits, movingNodes, resizeEdits } from "./sections.ts";
import { exportSvg } from "./svg-export.ts";

const text = "# Rollout **plan**\r\n\r\n- [ ] Ask [ops](https://example.com/a?b=1)  \r\n<b>raw</b>\r\n";
const box = (id: string, x: number, y: number, extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id, type: "box", x, y, width: 100, height: 60, label: id, ...extra });
const note = (extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id: "note", type: "note", x: 200, y: 20, width: 300, height: 200, label: "", view: "document", notes: text, ...extra });
const board = (...nodes: BoardNode[]): Board => validateBoard({ ...createBoard("Synthetic notes", "board"), nodes });
const edit = (current: Board, ...edits: Edit[]) => applyBatch(current, { baseRevision: current.revision, edits });
const find = (current: Board, id = "note") => current.nodes.find(node => node.id === id)!;

test("the title is the first line with words in it, without its Markdown", () => {
  for (const [source, title] of [
    [text, "Rollout plan"], ["", ""], ["  \n---\n```js\n", ""], ["\n\n> - [x] _Done_ `now`\n", "Done now"],
    ["1. ~~old~~ ![chart](x.png) name_with_marks", "old chart name_with_marks"], ["<https://example.com/x>", "https://example.com/x"],
    ["2 * 3 * 4", "2 * 3 * 4"], ["\\*literal\\*", "*literal*"], ["<script>alert(1)</script>", "<script>alert(1)</script>"],
  ]) assert.equal(noteTitle(source), title, source);
  assert.equal([...noteTitle("👋".repeat(500))].length, 160);
  assert.ok(noteTitle("> ".repeat(2000) + "deep").length <= 160);
});

test("a view switch keeps the ID, text, pin, connectors and the document's size", () => {
  let current = board(box("host", 0, 0), note({ pinnedTo: "host", groupId: "g" }), box("mate", 600, 0, { groupId: "g" }));
  current = edit(current, { type: "connect", edge: { id: "edge", from: "host", fromSide: "right", to: "note", toSide: "left", route: "bent", label: "" } });
  const before = find(current);
  const show = (view: NoteView) => {
    current = edit(current, { type: "updateNode", id: "note", patch: noteViewPatch(find(current), view)! });
    return find(current);
  };
  const icon = show("icon");
  assert.deepEqual([icon.width, icon.height, icon.document], [noteSize.icon, noteSize.icon, { width: 300, height: 200 }]);
  const title = show("title");
  assert.deepEqual([title.width, title.height, title.document], [noteSize.titleWidth, noteSize.titleHeight, { width: 300, height: 200 }]);
  assert.equal(noteViewPatch(title, "title"), undefined);
  assert.deepEqual(show("document"), before);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(current))), current);
  assert.equal(current.edges[0].to, "note");
});

test("sizes follow the view, wherever they come from", () => {
  assert.deepEqual(fitNote("document", { width: 10, height: 10 }), { width: noteSize.minWidth, height: noteSize.minHeight });
  // An agent can name a view and nothing else.
  assert.equal(find(edit(board(note()), { type: "updateNode", id: "note", patch: { view: "icon" } })).width, noteSize.icon);
  assert.equal(find(board({ id: "note", type: "note", x: 0, y: 0, width: 1, height: 1, label: "" })).view, "title");
  assert.deepEqual(resized(note(), { x: 40, y: 30 }, "se"), { x: 200, y: 20, width: 340, height: 230 });
  assert.equal(resized(note({ view: "title", height: 40 }), { x: 40, y: 30 }, "se").height, noteSize.titleHeight);
});

test("the format keeps Markdown exact and rejects fields that would hide or duplicate content", () => {
  assert.equal(find(board(note())).notes, text);
  const refuse = (extra: object, reason: RegExp) =>
    assert.throws(() => validateBoard({ ...createBoard("x", "x"), nodes: [box("host", 0, 0), { ...note(), ...extra }] }), reason);
  refuse({ label: "Second title" }, /first line/);
  refuse({ fill: "#ffffff" }, /first line/);
  refuse({ view: "table" }, /view must be one of/);
  refuse({ document: { width: 1, height: 1 } }, /shows its icon or title/);
  refuse({ view: "icon", document: { width: 0, height: 1 } }, /positive/);
  refuse({ notes: 4 }, /must be text/);
  refuse({ notion: { ref: "n1.secret" } }, /Notion/);
  refuse({ html: "<b>" }, /Unsupported field/);
  refuse({ pinnedTo: "gone" }, /missing item/);
  refuse({ pinnedTo: "note" }, /another note/);
  assert.throws(() => board(box("b", 0, 0, { pinnedTo: "b" })), /not a floating note/);
  assert.throws(() => board(box("b", 0, 0, { view: "icon" })), /not a table/);
  assert.throws(() => board(note(), note({ id: "other", pinnedTo: "note" })), /another note/);
});

test("a pinned note follows its host, directly or inside a section, and moves alone", () => {
  const section: BoardNode = { id: "section", type: "section", x: -20, y: -20, width: 180, height: 140, label: "Section" };
  const current = board(section, box("host", 0, 0, { parentId: "section" }), note({ pinnedTo: "host" }));
  for (const id of ["host", "section"]) {
    const ids = movingNodes(current, new Set([id]));
    assert.ok(ids.has("note"), id);
    const moved = edit(current, ...moveEdits(current, ids, { x: 15, y: 5 }));
    assert.deepEqual([find(moved).x, find(moved).y, find(moved).pinnedTo], [215, 25, "host"]);
  }
  assert.deepEqual([...movingNodes(current, new Set(["note"]))], ["note"]);
  assert.equal(pinHost(current.nodes, "note"), undefined);
  const labeled = board(box("host", 0, 0, { label: "", groupId: "g" }),
    { id: "label", type: "text", x: 0, y: 0, width: 50, height: 20, label: "Name", labelFor: "host", groupId: "g" });
  assert.equal(pinHost(labeled.nodes, "label")?.id, "host");
});

test("pinning and unpinning change neither place, section nor group", () => {
  const section: BoardNode = { id: "section", type: "section", x: 180, y: 0, width: 400, height: 300, label: "" };
  let current = board(section, box("host", 0, 0), note({ parentId: "section" }), box("mate", 520, 20, { width: 40, height: 40, parentId: "section" }));
  current = edit(current, ...groupEdits(current.nodes, new Set(["note", "mate"])));
  const before = find(current);
  assert.ok(before.groupId);
  current = edit(current, { type: "updateNode", id: "note", patch: { pinnedTo: "host" } });
  assert.deepEqual(find(current), { ...before, pinnedTo: "host" });
  current = edit(current, { type: "updateNode", id: "note", patch: { pinnedTo: undefined } });
  assert.deepEqual(find(current), before);
});

test("a note outlives its host, and undo brings the pin back without losing newer text", () => {
  const section: BoardNode = { id: "section", type: "section", x: -20, y: -20, width: 180, height: 140, label: "Section" };
  const current = board(section, box("host", 0, 0, { parentId: "section" }), note({ pinnedTo: "host" }));
  for (const removal of [{ type: "delete", id: "host" }, { type: "delete", id: "section", withContents: true }] as const) {
    const after = edit(current, removal);
    const { pinnedTo, ...kept } = find(current);
    assert.equal(pinnedTo, "host");
    assert.deepEqual(find(after), kept);
    assert.equal(find(after).notes, text);
    const typed = edit(after, { type: "updateNode", id: "note", patch: { notes: "Newer" } });
    const undone = validateBoard(keepDocuments(current, typed));
    assert.deepEqual([find(undone).pinnedTo, find(undone).notes], ["host", "Newer"]);
  }
});

test("a selected pinned note aligns on its own, and a scaled host carries a note it does not scale", () => {
  const current = board(box("host", 0, 0), box("other", 40, 200), note({ pinnedTo: "host" }));
  const ids = new Set(["host", "other", "note"]);
  for (const nodes of [current.nodes, [...current.nodes].reverse()]) {
    const aligned = edit({ ...current, nodes }, ...alignEdits({ ...current, nodes }, ids, "left"));
    assert.deepEqual(aligned.nodes.map(node => node.x), [0, 0, 0]);
  }
  const scale = new Set(["host", "other"]), frame: Rect = { x: 0, y: 0, width: 140, height: 260 };
  const placed = scaleMembers(current.nodes, scale, frame, { x: 140, y: 0 }, "se");
  const scaled = edit(current, ...scaleEdits(current, placed));
  assert.deepEqual([find(scaled).x, find(scaled).width], [250, 300]);
});

test("copy and paste carry the exact text and only a pin that comes along", () => {
  const current = board(box("host", 0, 0), note({ pinnedTo: "host" }));
  const paste = (...ids: string[]) => {
    const copy = captureCanvasCopy(current, new Set(ids))!;
    return { copy, after: edit(current, ...canvasPasteEdits(copy, { x: 900, y: 900 }).edits) };
  };
  assert.equal(paste("host").copy.nodes.length, 1, "copying the host does not duplicate the document");
  const alone = paste("note").after.nodes.at(-1)!;
  assert.deepEqual([alone.notes, alone.view, alone.pinnedTo], [text, "document", undefined]);
  const both = paste("host", "note").after.nodes;
  assert.equal(both.at(-1)!.pinnedTo, both.at(-2)!.id);
  assert.notEqual(both.at(-1)!.pinnedTo, "host");

  const portable = portableCanvasCopy(paste("host", "note").copy);
  assert.ok("copy" in portable && portable.copy.nodes[1].notes === text && portable.copy.nodes[1].pinnedTo === "host");
  const image: BoardNode = { id: "host", type: "image", x: 0, y: 0, width: 50, height: 50, label: "", assetId: "a".repeat(64) };
  const without = portableCanvasCopy(captureCanvasCopy(board(image, note({ pinnedTo: "host" })), new Set(["host", "note"]))!);
  assert.ok("copy" in without && without.copy.nodes.length === 1 && without.copy.nodes[0].pinnedTo === undefined);
  const secret = portableCanvasCopy(captureCanvasCopy(board(note({ notes: `/#view=board.${"a".repeat(64)}` })), new Set(["note"]))!);
  assert.ok("error" in secret && /review links/.test(secret.error));
});

test("a resized host keeps its pinned note in place and in its section", () => {
  const current = board(box("host", 0, 0), note({ pinnedTo: "host" }));
  const after = edit(current, ...resizeEdits(current, find(current, "host"), { width: 160, height: 90 }));
  assert.deepEqual(find(after), find(current));
});

test("the graph names a note, its view and pin, and leaves its text and links out", async () => {
  const section: BoardNode = { id: "section", type: "section", x: 180, y: 0, width: 400, height: 300, label: "Section" };
  const current = board(section, box("host", 0, 0), note({ parentId: "section", pinnedTo: "host", notes: "See https://example.com/?sig=1\n\nBody" }));
  const graph = readGraph(current, "section"), exported = graph.nodes.find(node => node.id === "note")!;
  assert.deepEqual([exported.label, exported.view, exported.pinnedTo], ["See [link]", "document", "host"]);
  assert.deepEqual(graph.externalNodeIds, ["host"]);
  assert.doesNotMatch(exportGraph(current), /Body|example\.com/);
  const valid = new Ajv().compile(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  assert.ok(valid(JSON.parse(exportGraph(current))), JSON.stringify(valid.errors));
  for (const wrong of [{ view: "table" }, { type: "box" }, { view: undefined }]) {
    assert.ok(!valid(JSON.parse(JSON.stringify({ ...graph, nodes: [{ ...exported, ...wrong }] }))), JSON.stringify(wrong));
  }
});

test("pictures draw each view as inert text and count what does not fit", async () => {
  const source = "# <script>x</script> & co\nhttps://example.com/secret\n" + "line\n".repeat(60);
  const svg = async (extra: Partial<BoardNode>) => exportSvg(board(note({ notes: source, ...extra })));
  const document = await svg({});
  assert.match(document, /&lt;script&gt;/);
  assert.doesNotMatch(document, /<script|example\.com/);
  assert.match(document, /… \d+ more lines/);
  assert.match(await svg({ view: "title" }), /co<\/text>/);
  assert.doesNotMatch(await svg({ view: "icon" }), /<text/);
  assert.match(await svg({ notes: undefined }), /Empty note/);
});

test("an exported note keeps task state, list markers, indent levels and quotes", async () => {
  const picture = (notes: string) => exportSvg(board(note({ notes, width: 360, height: 400 })));
  const open = await picture("- [ ] Warm cache"), done = await picture("- [x] Warm cache");
  // Both draw a box. Only the finished task draws a tick in it.
  for (const svg of [open, done]) assert.match(svg, />Warm cache<\/text>/);
  assert.equal(open.match(/<rect /g)!.length, done.match(/<rect /g)!.length);
  assert.equal(done.match(/<path /g)!.length, open.match(/<path /g)!.length + 1);

  const svg = await picture("## Steps\n\n3. Deploy\n3. Verify\n\n- bullet one\n  - nested\n\n> Quote line\n\n```\n- [x] code\n```");
  for (const marker of ["3.", "4.", "•", "◦"]) assert.ok(svg.includes(`>${marker}</text>`), marker);
  const left = (words: string) => Number(new RegExp(`<text[^>]* x="([\\d.]+)"[^>]*>${words}</text>`).exec(svg)![1]);
  assert.ok(left("Steps") < left("bullet one") && left("bullet one") < left("nested"));
  assert.ok(left("Steps") < left("Quote line"));
  assert.match(svg, /<rect [^>]*width="3" height="20"/);
  // Markers inside code are code.
  assert.match(svg, /IBM Plex Mono[^>]*>- \[x\] code</);
});

test("section Markdown adds each floating note exactly as written", () => {
  assert.equal(withNotes("Intro", [note({ notes: "# A\r\n" }), note({ notes: " " }), note({ notes: "B" })]), "Intro\n\n---\n\n# A\r\n\n---\n\nB");
  assert.equal(withNotes("", [note({ notes: "B" })]), "B");
});
