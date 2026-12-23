import assert from "node:assert/strict";
import test from "node:test";
import { claimRecents, libraryCache, recentsOwner } from "./library-cache.ts";
import type { LibraryEntry } from "./library-model.ts";

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key) };
};
const row = (n: number, title: string): LibraryEntry => ({ id: `00000000-0000-4000-8000-00000000000${n}`, title, openedAt: n, editedAt: null, revision: 0 });

test("a cached list is cleared when another library ID appears on the same browser profile", () => {
  const storage = memory();
  const cache = libraryCache(storage);
  cache.merge("library-a", [row(1, "Alice private plan")], 100, true);
  assert.equal(cache.read()?.entries[0].title, "Alice private plan");
  assert.equal(cache.reconcile("library-a")?.libraryId, "library-a");
  assert.equal(cache.read()?.entries.length, 1);
  assert.equal(cache.reconcile("library-b"), undefined);
  assert.equal(cache.read(), undefined);
  assert.equal([...storage.data.values()].some(value => value.includes("Alice private plan")), false);
  // A merge for the new person starts from nothing rather than inheriting rows.
  cache.merge("library-b", [row(2, "Bob plan")], 200, false);
  assert.deepEqual(cache.read()?.entries.map(entry => entry.title), ["Bob plan"]);
});

test("partial pages merge by ID, complete lists replace, and removals drop the row", () => {
  const cache = libraryCache(memory());
  cache.merge("a", [row(1, "One"), row(2, "Two")], 1, false);
  cache.merge("a", [{ ...row(2, "Two renamed") }, row(3, "Three")], 2, false);
  assert.deepEqual(cache.read()?.entries.map(entry => entry.title).sort(), ["One", "Three", "Two renamed"]);
  cache.drop(row(1, "").id);
  assert.equal(cache.read()?.entries.length, 2);
  cache.merge("a", [row(4, "Four")], 3, true);
  assert.deepEqual(cache.read()?.entries.map(entry => entry.title), ["Four"]);
  assert.equal(cache.read()?.savedAt, 3);
});

test("malformed or hostile cache bytes read as no cache", () => {
  const storage = memory();
  const cache = libraryCache(storage);
  for (const raw of ["not json", "null", "{}", JSON.stringify({ libraryId: 4, savedAt: 1, entries: [] }),
    JSON.stringify({ libraryId: "a", savedAt: "x", entries: [] }), JSON.stringify({ libraryId: "a", savedAt: 1, entries: "no" })]) {
    storage.setItem("vic-jam:library-cache", raw);
    assert.equal(cache.read(), undefined, raw);
  }
  storage.setItem("vic-jam:library-cache", JSON.stringify({ libraryId: "a", savedAt: 1, entries: [{ id: 1 }, row(1, "ok")] }));
  assert.deepEqual(cache.read()?.entries.map(entry => entry.title), ["ok"]);
});

test("old browser recents are offered once, to the person who claims them, never to another account", () => {
  const storage = memory();
  assert.equal(recentsOwner(storage, "a", true), "unclaimed"); // legacy recents: explicit choice required
  assert.equal(recentsOwner(storage, "a", false), "mine"); // nothing to attribute
  claimRecents(storage, "a");
  assert.equal(recentsOwner(storage, "a", true), "mine");
  assert.equal(recentsOwner(storage, "b", true), "other"); // another account on the same profile
  assert.equal(recentsOwner(storage, "b", false), "other");
});
