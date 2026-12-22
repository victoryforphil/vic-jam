import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createBoardFiles, DraftConflict } from "./files.ts";
import { applyBatch, createBoard, keepDocuments, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { moveEdits, subtree } from "./sections.ts";

const markdown = await readFile(new URL("../../test/fixtures/notes.md", import.meta.url), "utf8");
const section: BoardNode = { id: "validation", type: "section", x: 0, y: 0, width: 400, height: 300, label: "Validation" };
const run = (board: Board, ...edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
const note = (id: string, notes: string): Edit => ({ type: "updateNode", id, patch: { notes } });
const notesOf = (board: Board, id = section.id) => board.nodes.find(node => node.id === id)?.notes;

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: data.set.bind(data), removeItem: data.delete.bind(data) };
}

const parent = { ...section, id: "rfc", label: "RFC", x: -50, y: -50, width: 800, height: 600 };
const board = run(createBoard("RFC", "notes"), { type: "create", node: parent }, { type: "create", node: { ...section, parentId: "rfc" } });

test("exact Markdown survives rename, move, autosave, reopen and a portable file", async () => {
  for (const source of [markdown, markdown.replace(/\n/g, "\r\n"), "  \n\ttabs \r mixed\r\n🧪\u200b", "\n"]) {
    let current = run(board, note(section.id, source), note("rfc", "Parent"));
    current = run(current, { type: "label", id: section.id, label: "Checks" });
    current = run(current, ...moveEdits(current, subtree(current, "rfc"), { x: 40, y: 15 }));
    const store = storage();
    const files = createBoardFiles(validateBoard, store);
    await files.save(current);
    const reopened = createBoardFiles(validateBoard, store).load()!;
    assert.equal(notesOf(reopened), source);
    assert.equal(notesOf(reopened, "rfc"), "Parent");
    const file = new File([files.serialize(reopened)], "notes.vicjam.json");
    assert.equal(notesOf(await createBoardFiles(validateBoard, storage()).open(file)), source);
  }
});

test("only sections carry notes, empty notes are omitted and older boards are unchanged", () => {
  assert.ok(!("notes" in run(run(board, note(section.id, "x")), note(section.id, "")).nodes[1]));
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.throws(() => run(board, { type: "create", node: { ...section, id: "box", type: "box", notes: "x" } }), /Only sections/);
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...section, notes: { html: "x" } }] }), /notes must be text/);
});

test("canvas undo keeps current notes and restores a deleted section with its own", () => {
  const before = run(board, note(section.id, "First"));
  const moved = run(before, { type: "move", id: section.id, x: 9, y: 9 });
  const written = run(moved, note(section.id, "First and second"));
  const undone = keepDocuments(before, written);
  assert.equal(notesOf(undone), "First and second");
  assert.equal(undone.nodes[1].x, 0);
  // Clearing notes is an edit too. Undoing a move must not bring the old text back.
  assert.equal(notesOf(keepDocuments(before, run(moved, note(section.id, "")))), undefined);
  assert.equal(notesOf(keepDocuments(written, run(written, { type: "delete", id: section.id }))), "First and second");
});

test("both section deletion choices preserve the right notes on undo", () => {
  const before = run(board, note("rfc", "Parent"), note(section.id, markdown));
  const only = run(before, { type: "delete", id: "rfc" });
  assert.equal(notesOf(only, "rfc"), undefined);
  assert.equal(notesOf(only), markdown);
  const edited = run(only, note(section.id, "Changed after deletion"));
  const restored = keepDocuments(before, edited);
  assert.equal(notesOf(restored, "rfc"), "Parent");
  assert.equal(notesOf(restored), "Changed after deletion");

  const withContents = run(before, { type: "delete", id: "rfc", withContents: true });
  assert.equal(withContents.nodes.length, 0);
  const allRestored = keepDocuments(before, withContents);
  assert.equal(notesOf(allRestored, "rfc"), "Parent");
  assert.equal(notesOf(allRestored), markdown);
});

test("a second tab cannot replace newer notes and can keep its own copy", async () => {
  const store = storage();
  const [a, b] = [createBoardFiles(validateBoard, store), createBoardFiles(validateBoard, store)];
  await a.save(board);
  b.load("notes");
  const fromA = run(board, note(section.id, "From A")), fromB = run(board, note(section.id, "From B"));
  await a.save(fromA);
  await assert.rejects(b.save(fromB), DraftConflict);
  await assert.rejects(b.save(run(fromB, note(section.id, "Still B"))), DraftConflict);
  await b.save({ ...fromB, id: "copy" });
  assert.equal(notesOf(a.load("notes")!), "From A");
  assert.equal(notesOf(a.load("copy")!), "From B");
  assert.deepEqual((await a.drafts()).map(draft => draft.id), ["copy", "notes"]);
});
