import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cloudSync } from "./cloud-sync.ts";
import { boardFiles } from "./files.ts";
import { applyBatch, createBoard, type Board, type BoardNode } from "./model.ts";
import { useDocument } from "./use-document.ts";

const panel: BoardNode = { id: "panel", type: "code", x: 0, y: 0, width: 440, height: 280, label: "",
  source: "", language: "typescript" };

const data = new Map<string, string>();
Object.assign(globalThis, { window: { navigator: {}, localStorage: {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value); },
  removeItem: (key: string) => { data.delete(key); },
} } });

function open(...args: Parameters<typeof useDocument>) {
  let doc!: ReturnType<typeof useDocument>;
  renderToStaticMarkup(createElement(() => { doc = useDocument(...args); return null; }));
  return doc;
}
const storedSource = (id: string) => (JSON.parse(data.get("vic-jam:board:" + id)!) as Board).nodes[0].source;

// No timer, render or effect runs between a keystroke and these assertions.
test("a code keystroke is in the local draft at once and survives an immediate switch", async () => {
  const doc = open();
  doc.commit({ type: "create", node: panel });
  const { id } = doc.current;
  doc.writeSource("panel", "const a = 1");
  doc.writeSource("panel", "const a = 1;");
  assert.equal(storedSource(id), "const a = 1;");

  const other = createBoard("Other");
  await boardFiles.save(other);
  doc.writeSource("panel", "const a = 1;\n");
  await doc.openDraft(other.id);
  assert.equal(doc.current.id, other.id);
  await doc.openDraft(id);
  assert.equal(doc.current.nodes[0].source, "const a = 1;\n");
});

test("a code keystroke is in the cloud recovery journal at once", () => {
  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [{ type: "create", node: panel }] });
  let journaled: Board | undefined;
  const cloud = cloudSync({ board, persist: entry => { journaled = entry?.board; }, online: () => true,
    loadImage: async () => new Blob(), service: {} as never });
  open(undefined, cloud).writeSource("panel", "let b");
  assert.equal(journaled?.nodes[0].source, "let b");
});

test("a deleted cloud drawing refuses edits but keeps text typed before the deletion", () => {
  const table: BoardNode = { id: "table", type: "table", x: 0, y: 0, width: 300, height: 100, label: "", cells: [["old"]] };
  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [{ type: "create", node: panel }, { type: "create", node: table }] });
  let journaled: Board | undefined;
  const cloud = cloudSync({ board, persist: entry => { journaled = entry?.board; }, online: () => true,
    loadImage: async () => new Blob(), service: {} as never });
  const doc = open(undefined, cloud);
  doc.writeCell("table", 0, 0, "typed before");
  doc.markDeleted();
  const cells = () => doc.current.nodes.find(node => node.id === "table")!.cells;
  assert.deepEqual(cells(), [["typed before"]]);
  assert.deepEqual(journaled?.nodes.find(node => node.id === "table")!.cells, [["typed before"]]);

  const kept = doc.current;
  doc.writeSource("panel", "too late");
  doc.writeCell("table", 0, 0, "too late");
  doc.flush();
  assert.equal(doc.commit({ type: "delete", id: "panel" }), undefined);
  doc.history();
  assert.deepEqual(doc.current, kept);
});

test("text in an open label is stored at once, off the board and out of history, on local and cloud boards", async () => {
  const box: BoardNode = { id: "box", type: "box", x: 0, y: 0, width: 168, height: 96, label: "Old" };
  const typed = (label: string) => [{ type: "updateNode" as const, id: "box", patch: { label } }];

  const doc = open();
  doc.commit({ type: "create", node: box });
  const { current } = doc;
  const stored = () => (JSON.parse(data.get("vic-jam:board:" + current.id)!) as Board).nodes.find(node => node.id === "box")!.label;
  doc.holdLabel(typed("New name"));
  await Promise.resolve();
  assert.equal(stored(), "New name");
  assert.equal(doc.current, current);
  doc.holdLabel(); // Escape.
  await Promise.resolve();
  assert.equal(stored(), "Old");
  doc.holdLabel(typed("Half"));
  doc.commit(...typed("Whole"));
  assert.equal(doc.current.nodes.find(node => node.id === "box")!.label, "Whole");
  doc.history(); // One step back is the text from before the edit.
  assert.equal(doc.current.nodes.find(node => node.id === "box")!.label, "Old");

  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [{ type: "create", node: box }] });
  let journal: { board: Board; baseRevision: number | null } | undefined;
  const cloud = cloudSync({ board, persist: entry => { journal = entry; }, online: () => true,
    loadImage: async () => new Blob(), service: {} as never });
  const shared = open(undefined, cloud);
  shared.holdLabel(typed("New name"));
  assert.equal(journal?.board.nodes[0].label, "New name");
  // Recovery refuses a journal that is not newer than its base.
  assert.ok(journal!.board.revision > journal!.baseRevision!);
  assert.equal(cloud.snapshot().board, board);
  shared.holdLabel();
  assert.equal(journal, undefined);
});
