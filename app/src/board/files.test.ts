import assert from "node:assert/strict";
import test from "node:test";
import { createBoardFiles } from "./files.ts";

const board = {
  formatVersion: 1,
  id: "request-path",
  title: "Gateway → Worker",
  revision: 0,
  nodes: [
    { id: "a", type: "box", x: -20, y: 0, width: 160, height: 80, label: "Gateway" },
    { id: "b", type: "box", x: 320, y: 90, width: 160, height: 80, label: "Worker" },
  ],
  edges: [{ id: "e", from: "a", to: "b", fromSide: "right", toSide: "left", route: "bent", label: "POST" }],
};
const edit = { ...board, title: "Revised", revision: 1 };

function validate(value: unknown): typeof board {
  if (!value || typeof value !== "object" || !("formatVersion" in value) || value.formatVersion !== 1) {
    throw new Error("Unsupported formatVersion");
  }
  return value as typeof board;
}

class Local {
  data = new Map<string, string>();
  rejectKey = "";
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (key === this.rejectKey) throw new DOMException("Storage full", "QuotaExceededError");
    this.data.set(key, value);
  }
}

test("reload selects the last board and retains other boards and the prior revision", async () => {
  const store = new Local();
  const first = createBoardFiles(validate, store);
  assert.equal(first.load(), null);
  await first.save(board);
  await first.save(edit);
  await first.save(edit);
  await first.save({ ...board, id: "second" });
  const next = createBoardFiles(validate, store);
  assert.equal(next.load()?.id, "second");
  assert.deepEqual(next.load(board.id), edit);
  assert.deepEqual(next.recover(board.id), board);
});

test("opening a portable file preserves geometry, connector anchors and object IDs", async () => {
  const files = createBoardFiles(validate, new Local());
  const exported = new File([files.serialize(board)], "flow.vicjam.json");
  assert.deepEqual(await files.open(exported), board);
  await files.save(edit);
  const imported = await files.open(exported);
  assert.notEqual(imported.id, board.id);
  assert.deepEqual({ ...imported, id: board.id }, board);
  assert.deepEqual(files.load(), edit);
  await files.save(imported);
  assert.deepEqual(files.load(board.id), edit);
});

test("invalid imports and saves never replace a good snapshot", async () => {
  const files = createBoardFiles(validate, new Local());
  await files.save(board);
  await assert.rejects(files.open(new File(["{"], "broken.json")), /Invalid JSON/);
  await assert.rejects(files.open(new File(['{"formatVersion":2}'], "future.json")), /Unsupported/);
  await assert.rejects(files.open(new File([new Uint8Array(16 * 1024 * 1024 + 1)], "big.json")), /16 MiB/);
  await assert.rejects(files.save({ ...board, formatVersion: 2 }), /Unsupported/);
  assert.deepEqual(files.load(), board);
  assert.equal(files.recover(), null);
});

test("an unreadable head leaves the previous valid snapshot recoverable", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  await files.save(board);
  await files.save(edit);
  store.setItem("vic-jam:board:" + board.id, "{");
  assert.throws(() => files.load(), /Invalid JSON/);
  assert.deepEqual(files.recover(), board);
  await assert.rejects(files.save(board), /another tab/);
  assert.deepEqual(files.recover(), board);
});

test("non-browser storage never takes a process-wide navigator lock", async t => {
  t.mock.getter(globalThis, "navigator", () => {
    throw new Error("A local storage adapter must not use the Node lock manager.");
  });
  const files = createBoardFiles(validate, new Local());
  await files.save(board);
  await files.save(edit);
  assert.deepEqual(files.load(), edit);
});

test("stale writers cannot clobber another tab even when revisions tie or jump ahead", async () => {
  const store = new Local();
  const a = createBoardFiles(validate, store);
  const b = createBoardFiles(validate, store);
  await a.save(board);
  assert.deepEqual(b.load(), board);
  await a.save(edit);
  await assert.rejects(b.save({ ...board, revision: 1 }), /another tab/);
  await assert.rejects(b.save({ ...board, revision: 2 }), /another tab/);
  await assert.rejects(a.save(board), /older revision/);
  assert.deepEqual(b.load(), edit);
  assert.deepEqual(b.recover(), board);
});

test("quota failures during backup or current write still allow JSON export and retry", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  await files.save(board);
  for (const prefix of ["vic-jam:previous:", "vic-jam:board:"]) {
    store.rejectKey = prefix + board.id;
    await assert.rejects(files.save(edit), /Storage full/);
    assert.deepEqual(files.load(), board);
    assert.deepEqual(JSON.parse(files.serialize(edit)), edit);
  }
  store.rejectKey = "";
  await files.save(edit);
  assert.deepEqual(files.load(), edit);
});

test("blocked storage does not block opening or exporting a file", async () => {
  const deny = () => { throw new DOMException("Storage disabled", "SecurityError"); };
  const files = createBoardFiles(validate, { getItem: deny, setItem: deny });
  const copy = await files.open(new File([files.serialize(board)], "flow.vicjam.json"));
  assert.deepEqual(copy.nodes, board.nodes);
  await assert.rejects(files.save(copy), /Storage disabled/);
  assert.equal(JSON.parse(files.serialize(copy)).id, copy.id);
});
