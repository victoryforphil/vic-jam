import assert from "node:assert/strict";
import test from "node:test";
import { createBoard } from "./model.ts";
import { webBoardStore } from "./web-board-store.ts";

const primary = createBoard("Synthetic cloud board", "00000000-0000-4000-8000-000000000001");
const sibling = createBoard("Sibling", "00000000-0000-4000-8000-000000000002");

function fixture() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: data.set.bind(data),
    removeItem: data.delete.bind(data),
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
  };
  const store = webBoardStore(storage);
  store.remember(sibling, "explicit");
  store.remember(primary, "explicit");
  return { data, storage, store };
}

test("cloud removal and Undo only write personal list metadata and leave recovery bytes intact", () => {
  const { data, store } = fixture();
  const journal = { board: { ...primary, revision: 1 }, baseRevision: 0, conflict: true };
  store.journal("synthetic-recovery").write(journal);
  const before = [...data];
  store.setRecentRemoved(primary.id, true);
  assert.deepEqual(store.recents(), [{ id: sibling.id, title: sibling.title }]);
  assert.equal(store.last(), primary.id);
  assert.deepEqual(store.journal("synthetic-recovery").read(primary.id), journal);
  for (const [key, value] of before) assert.equal(data.get(key), value);

  store.setRecentRemoved(primary.id, false);
  assert.deepEqual(store.recents().map(row => row.id), [primary.id, sibling.id]);
  assert.deepEqual([...data], before);
});

test("sync and startup keep a current cloud board hidden until it is opened explicitly", () => {
  const { storage, store } = fixture();
  store.setRecentRemoved(primary.id, true);
  const reloaded = webBoardStore(storage);
  assert.equal(reloaded.last(), primary.id);
  reloaded.remember(primary, "resume");
  const edit = { ...primary, title: "Synced change", revision: 1 };
  reloaded.remember(edit);
  assert.deepEqual(reloaded.recents().map(row => row.id), [sibling.id]);
  reloaded.remember(edit, "explicit");
  reloaded.remember(edit, "explicit");
  assert.deepEqual(reloaded.recents(), [{ id: primary.id, title: edit.title }, { id: sibling.id, title: sibling.title }]);
});

test("Undo retains a hidden row even after new opens fill the visible list", () => {
  const { store } = fixture();
  store.setRecentRemoved(primary.id, true);
  for (let i = 3; i < 33; i++) {
    store.remember(createBoard(`Synthetic ${i}`, `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`), "explicit");
  }
  const beforeUndo = store.recents();
  assert.equal(beforeUndo.length, 30);
  store.setRecentRemoved(primary.id, false);
  assert.deepEqual(store.recents(), [...beforeUndo, { id: primary.id, title: primary.title }]);
});
