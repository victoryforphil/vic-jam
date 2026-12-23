import assert from "node:assert/strict";
import test from "node:test";
import { BoardServiceError } from "./cloud.ts";
import { cloudSync } from "./cloud-sync.ts";
import { journalClaims } from "./journal-claim.ts";
import { createBoard, type Board } from "./model.ts";
import { webBoardStore } from "./web-board-store.ts";

const account = "a".repeat(64), other = "b".repeat(64);
const id = "00000000-0000-4000-8000-000000000001";
const base = createBoard("Synthetic", id);
const edit = (title: string, revision: number): Board => ({ ...base, title, revision });

/** Web Locks for one profile. Every tab of the profile shares it. */
function profile() {
  const names = new Set<string>(), data = new Map<string, string>();
  const locks = {
    async request(name: string, options: LockOptions, run: (lock: Lock | null) => unknown) {
      if (names.has(name) && options.ifAvailable) return run(null);
      while (names.has(name)) {
        options.signal?.throwIfAborted();
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      names.add(name);
      try { return await run({ name, mode: "exclusive" }); } finally { names.delete(name); }
    },
    query: async () => ({ held: [...names].map(name => ({ name })) }),
  } as unknown as LockManager;
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key), get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null };
  return { locks, store: webBoardStore(storage), claims: journalClaims("", async () => account, locks) };
}

test("a duplicated tab gets its own journal, and a reload keeps the one it had", async () => {
  const { store, claims } = profile();
  const first = await claims.open(store, id);
  const copy = await claims.open(store, id, first.key);
  assert.notEqual(copy.key, first.key);
  first.release();
  assert.equal((await claims.open(store, id, first.key)).key, first.key);
});

test("a new visit continues the draft that a closed tab left, and never one that is still open", async () => {
  const { store, claims } = profile();
  const first = await claims.open(store, id);
  store.journal(first.key).write({ board: edit("Offline", 1), baseRevision: 0, account });
  const second = await claims.open(store, id);
  assert.notEqual(second.key, first.key);
  assert.deepEqual(await claims.elsewhere(store, id, second.key), { key: undefined });
  first.release();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(await claims.elsewhere(store, id, second.key), { key: first.key });
  assert.equal((await claims.open(store, id)).key, first.key);
  assert.equal(await claims.elsewhere(store, "00000000-0000-4000-8000-000000000002", second.key), undefined);
});

test("a draft set aside for the cloud version is reported, but opens only by name", async () => {
  const { store, claims } = profile();
  store.journal("draft").write({ board: edit("Mine", 1), baseRevision: 0, conflict: true, setAside: true, account });
  const visit = await claims.open(store, id);
  assert.notEqual(visit.key, "draft");
  assert.deepEqual(await claims.elsewhere(store, id, visit.key), { key: "draft" });
  assert.equal((await claims.open(store, id, "draft")).key, "draft");
});

test("another account's draft is never loaded, listed or discarded, and one without an account opens only by name", async () => {
  const { store, claims, locks } = profile();
  const theirs = journalClaims("", async () => other, locks), unknown = journalClaims("", async () => undefined, locks);
  store.journal("mine").write({ board: edit("Mine", 1), baseRevision: 0, account });
  const visit = await theirs.open(store, id);
  assert.notEqual(visit.key, "mine");
  // A reload of my tab after they sign in.
  assert.notEqual((await theirs.open(store, id, "mine")).key, "mine");
  assert.equal(await theirs.elsewhere(store, id, visit.key), undefined);
  assert.deepEqual((await theirs.drafts(store)).rows, []);
  for (const claims of [theirs, unknown]) await assert.rejects(claims.discard(store, "mine", 1), /are yours/);
  assert.notEqual((await unknown.open(store, id)).key, "mine");
  assert.equal((await claims.open(store, id)).key, "mine");

  const older = profile();
  older.store.journal("older").write({ board: edit("Older", 1), baseRevision: 0 });
  const later = await older.claims.open(older.store, id);
  assert.notEqual(later.key, "older");
  assert.deepEqual(await older.claims.elsewhere(older.store, id, later.key), { key: "older" });
});

test("discarding refuses a draft that is open, or that changed since it was listed", async () => {
  const { store, claims, locks } = profile();
  const tab = await claims.open(store, id);
  store.journal(tab.key).write({ board: edit("Mine", 1), baseRevision: 0 });
  await assert.rejects(claims.discard(store, tab.key, 1), /open in another tab/);
  await assert.rejects(journalClaims("", async () => account, null).discard(store, tab.key, 1), /open in another tab/);
  store.journal(tab.key).write({ board: edit("Mine again", 2), baseRevision: 0 });
  tab.release();
  await assert.rejects(claims.discard(store, tab.key, 1), /changed since/);
  assert.equal(store.recoveries().length, 1);
  // Another account's lock on the same key is a different journal.
  await journalClaims("other", async () => other, locks).claim(tab.key);
  await claims.discard(store, tab.key, 2);
  assert.deepEqual(store.recoveries(), []);
});

test("a conflict in a duplicated tab doesn't stop the first tab, and a taken journal gives the real reason", async () => {
  const { store, claims } = profile();
  let cloud = base;
  const service = { read: async () => cloud, save: async (board: Board, revision: number) => {
    if (revision !== cloud.revision) throw new BoardServiceError(409, "changed");
    return cloud = board;
  } };
  const tab = (key: string) => {
    const outbox = store.journal(key);
    const sync = cloudSync({ board: base, service: service as never, persist: entry => outbox.write(entry), loadImage: async () => new Blob(), online: () => true });
    sync.start();
    return sync;
  };
  const key = (await claims.open(store, id)).key;
  const one = tab(key), two = tab((await claims.open(store, id, key)).key);
  one.stage(edit("One", 1));
  await one.retry();
  two.stage(edit("Two", 1));
  await two.retry();
  assert.equal(two.snapshot().status, "Conflict");
  one.stage(edit("One more", 2));
  await one.retry();
  assert.equal(one.snapshot().status, "Saved to cloud");
  assert.equal(cloud.title, "One more");
  assert.deepEqual(store.recoveries().map(row => row.board.title), ["Two"]);

  store.journal(key).write({ board: edit("Someone else", 3), baseRevision: 2 });
  one.stage(edit("Refused", 3));
  assert.match(one.snapshot().message!, /Another tab changed/);
  assert.equal(one.snapshot().unsafe, true);
  one.stop();
  two.stop();
});

test("unfinished text is journaled for the next visit, and typing in a set-aside draft makes it current again", async () => {
  const { store, claims } = profile();
  const first = await claims.open(store, id), outbox = store.journal(first.key);
  const service = { save: async () => { throw new BoardServiceError(409, "changed"); } };
  const sync = cloudSync({ board: base, service: service as never, online: () => true, loadImage: async () => new Blob(),
    persist: entry => outbox.write(entry && { ...entry, account }) });
  sync.start();
  sync.keep(edit("Half typed", 1));
  assert.deepEqual(store.pendingDrafts(id, account), [first.key]);
  sync.stage(edit("Mine", 1));
  await sync.retry();
  assert.equal(sync.snapshot().status, "Conflict");
  sync.setAside();
  assert.deepEqual(store.pendingDrafts(id, account), []);
  sync.keep(edit("Mine, half typed", 2));
  assert.deepEqual(store.pendingDrafts(id, account), [first.key]);
  assert.equal(store.recoveries()[0].board.title, "Mine, half typed");
  sync.stop();
});
