import assert from "node:assert/strict";
import test from "node:test";
import { createBoardFiles, DraftDeleted, type DraftDeletion } from "./files.ts";
import { createBoard, validateBoard, type Board } from "./model.ts";
import { webBoardStore } from "./web-board-store.ts";

const shared = "a".repeat(64), own = "b".repeat(64), backup = "c".repeat(64);
const picture = (assetId: string) => ({ id: "p" + assetId[0], type: "image" as const, assetId, label: "", x: 0, y: 0, width: 10, height: 10 });
const board = (title: string, revision: number, ...assets: string[]): Board =>
  ({ ...createBoard(title), revision, nodes: assets.map(picture) });

function profile() {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key), get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null };
  const images = new Set([shared, own, backup]);
  const cleanup = (more: DraftDeletion = {}): DraftDeletion => ({
    removeImage: async asset => void images.delete(asset), journals: () => webBoardStore(storage).journaled(), ...more });
  return { data, storage, images, cleanup, tab: () => createBoardFiles<Board>(validateBoard, storage) };
}

test("deleting a draft removes its copies, index entry and flags, keeps every other draft and only shared images", async () => {
  const { data, images, cleanup, tab } = profile();
  const files = tab();
  const other = board("Kept", 0, shared);
  const mine = board("Going", 0, shared, backup);
  await files.save(other);
  await files.save(mine);
  await files.save({ ...mine, revision: 1, nodes: [picture(shared), picture(own)] });
  files.setRecentRemoved(mine.id, true);
  const kept = data.get("vic-jam:board:" + other.id);
  assert.equal(data.get("vic-jam:last-board"), mine.id);

  assert.deepEqual(await files.deleteDraft(mine.id, cleanup()), { removed: 2 });
  assert.deepEqual([...images], [shared]);
  assert.deepEqual([...data.keys()].filter(key => key.includes(mine.id)), []);
  assert.equal(data.has("vic-jam:last-board"), false);
  assert.deepEqual((await files.drafts()).map(draft => draft.title), ["Kept"]);
  assert.equal(data.get("vic-jam:board:" + other.id), kept);
  assert.equal(data.has("vic-jam:images-unused:v1"), false);
});

test("a stale tab, a never-loaded tab and an old JSON file cannot bring a deleted draft back", async () => {
  const { data, cleanup, tab } = profile();
  const files = tab(), stale = tab();
  const mine = board("Going", 0);
  await files.save(mine);
  stale.load(mine.id);
  await files.deleteDraft(mine.id, cleanup());
  for (const writer of [stale, tab(), files]) {
    await assert.rejects(writer.save({ ...mine, revision: 5 }), (error: unknown) => error instanceof DraftDeleted);
  }
  assert.equal(data.has("vic-jam:board:" + mine.id), false);
  const imported = await files.open(new File([files.serialize(mine)], "old.vicjam.json"));
  assert.notEqual(imported.id, mine.id);
  await files.save(imported);
  assert.equal(files.load(imported.id)?.title, "Going");
});

test("images wait while another editor is open or this one still shows them, then a later cleanup removes them", async () => {
  const { data, images, cleanup, tab } = profile();
  const files = tab();
  const mine = board("Going", 0, own, backup);
  await files.save(mine);
  assert.deepEqual(await files.deleteDraft(mine.id, cleanup({ othersOpen: async () => true })), { removed: 0 });
  assert.equal(images.size, 3);
  // The other tab closed. This tab's undo history still needs one of them.
  assert.deepEqual(await files.cleanImages(cleanup({ keep: () => [own], othersOpen: async () => false })), { removed: 1 });
  assert.deepEqual([...images], [shared, own]);
  assert.deepEqual(await files.cleanImages(cleanup()), { removed: 1 });
  assert.deepEqual([...images], [shared]);
  assert.equal(data.has("vic-jam:images-unused:v1"), false);
  // With nothing waiting, cleanup never looks for other orphans.
  assert.deepEqual(await files.cleanImages(cleanup()), { removed: 0 });
  assert.deepEqual([...images], [shared]);
});

test("a draft that adopts an image while cleanup waits keeps it", async () => {
  const { images, cleanup, tab } = profile();
  const files = tab();
  const mine = board("Going", 0, own);
  await files.save(mine);
  await files.deleteDraft(mine.id, cleanup({ othersOpen: async () => true }));
  await files.save(board("Pasted again", 0, own));
  assert.deepEqual(await files.cleanImages(cleanup()), { removed: 0 });
  assert.ok(images.has(own));
});

test("unsynced cloud journals keep their images, and an unreadable copy keeps them all", async () => {
  const { data, storage, images, cleanup, tab } = profile();
  const files = tab();
  const cloud = board("Cloud", 2, own);
  webBoardStore(storage).journal("key").write({ board: { ...cloud, revision: 3, nodes: [] }, baseRevision: 1,
    attempt: { board: cloud, requestId: crypto.randomUUID() } });
  const mine = board("Going", 0, own, backup);
  await files.save(mine);
  assert.deepEqual(await files.deleteDraft(mine.id, cleanup()), { removed: 1 });
  assert.deepEqual([...images], [shared, own]);
  assert.equal(data.has("vic-jam:web-outbox:key"), true, "a recovery journal is never deleted with a draft");

  const second = board("Going too", 0, shared);
  await files.save(second);
  data.set("vic-jam:web-outbox:broken", "{");
  assert.deepEqual(await files.deleteDraft(second.id, cleanup()), { removed: 0 });
  assert.ok(images.has(shared));
});
