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
  removeItem(key: string) { this.data.delete(key); }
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
  const files = createBoardFiles(validate, { getItem: deny, setItem: deny, removeItem: deny });
  const copy = await files.open(new File([files.serialize(board)], "flow.vicjam.json"));
  assert.deepEqual(copy.nodes, board.nodes);
  await assert.rejects(files.save(copy), /Storage disabled/);
  assert.equal(JSON.parse(files.serialize(copy)).id, copy.id);
});

test("drafts reopen by identity after New, import and restart, including duplicate titles", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  await files.save(board);
  const second = { ...board, id: "second" };
  await files.save(second);
  const imported = await files.open(new File([files.serialize(board)], "import.json"));
  await files.save(imported);
  const restart = createBoardFiles(validate, store);
  assert.equal(restart.load()?.id, imported.id);
  const drafts = await restart.drafts();
  assert.equal(drafts.length, 3);
  assert.equal(new Set(drafts.map(draft => draft.number)).size, 3);
  assert.ok(drafts.every(draft => draft.title === board.title));
  assert.deepEqual(await restart.activate(board.id), board);
  assert.deepEqual(restart.load(), board);
  await restart.save(edit);
  assert.deepEqual(restart.load(), edit);
  assert.deepEqual(restart.load(second.id), second);
  assert.deepEqual(restart.load(imported.id), imported);
  assert.equal((await restart.drafts()).length, 3);
});

test("migrates legacy keys once without reading unrelated values, grants or previous revisions", async () => {
  const store = new Local();
  store.setItem("vic-jam:board:" + board.id, JSON.stringify(board));
  store.setItem("vic-jam:sharing:local:" + board.id, "private grant");
  store.setItem("vic-jam:previous:" + board.id, "previous");
  store.setItem("other:vic-jam:board:demo", "unrelated");
  let scans = 0;
  const files = createBoardFiles(validate, {
    length: store.data.size,
    key(i) { scans++; return [...store.data.keys()][i] ?? null; },
    getItem(key) {
      if (!["vic-jam:drafts:v1", "vic-jam:board:" + board.id, "vic-jam:recent-removed:local:" + board.id].includes(key)) {
        assert.fail("Unexpected storage read");
      }
      return store.getItem(key);
    },
    setItem: store.setItem.bind(store),
    removeItem: store.removeItem.bind(store),
  });
  assert.deepEqual(await files.drafts(), [{ id: board.id, number: 1, title: board.title, revision: 0, removed: false }]);
  await files.drafts();
  assert.equal(scans, 4);
});

test("Recents removal and Undo do not change the draft, backup, share metadata or active board", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  const sibling = { ...board, id: "second" };
  await files.save(sibling);
  await files.save(board);
  await files.save(edit);
  store.setItem("vic-jam:sharing:local:" + board.id, "synthetic share metadata");
  const before = [...store.data];

  files.setRecentRemoved(board.id, true);
  assert.deepEqual((await files.drafts()).map(row => [row.id, row.removed]), [[board.id, true], [sibling.id, false]]);
  for (const [key, value] of before) assert.equal(store.getItem(key), value);
  files.setRecentRemoved(board.id, false);
  assert.deepEqual([...store.data], before);
  assert.ok((await files.drafts()).every(row => !row.removed));

  files.setRecentRemoved(board.id, true);
  const reopened = createBoardFiles(validate, store);
  assert.deepEqual(reopened.load(), edit);
  assert.deepEqual(reopened.recover(), board);
  const newer = { ...edit, revision: 2, title: "Autosaved" };
  await reopened.save(newer);
  assert.deepEqual((await reopened.drafts()).filter(row => row.removed).map(row => row.id), [board.id]);
  await reopened.activate(sibling.id);
  assert.deepEqual(await reopened.activate(board.id), newer); // No portable copy was made.
  assert.deepEqual(reopened.recover(), edit);
  assert.deepEqual((await reopened.drafts()).map(row => [row.id, row.removed]), [[board.id, false], [sibling.id, false]]);
});

test("invalid or missing drafts cannot replace the active board, even after listing", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  await files.save(board);
  await files.save({ ...board, id: "active" });
  const key = "vic-jam:board:" + board.id;
  for (const bad of ["{", JSON.stringify({ ...board, id: "wrong" }), null]) {
    if (bad === null) store.data.delete(key);
    else store.setItem(key, bad);
    const row = (await files.drafts()).find(draft => draft.id === board.id);
    assert.equal(row?.revision, null);
    await assert.rejects(files.activate(board.id));
    assert.equal(store.getItem(key), bad);
    assert.equal(files.load()?.id, "active");
  }
});

test("opening the list in a stale tab cannot authorize an overwrite", async () => {
  const store = new Local();
  const first = createBoardFiles(validate, store);
  const stale = createBoardFiles(validate, store);
  await first.save(board);
  assert.deepEqual(stale.load(), board);
  await first.save(edit);
  assert.equal((await stale.drafts())[0].revision, 1);
  await assert.rejects(stale.save({ ...board, revision: 2 }), /another tab/);
  assert.deepEqual(first.load(), edit);
});

test("a failed last-board pointer write keeps the previous selection", async () => {
  const store = new Local();
  const files = createBoardFiles(validate, store);
  await files.save(board);
  await files.save({ ...board, id: "second" });
  store.rejectKey = "vic-jam:last-board";
  await assert.rejects(files.activate(board.id), /Storage full/);
  assert.equal(files.load()?.id, "second");
});
