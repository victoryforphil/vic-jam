import assert from "node:assert/strict";
import test from "node:test";
import { boardIdFromLink, cachedTitle, libraryLimits, pageEntries, searchEntries, sortEntries, type LibraryEntry } from "./library-model.ts";
import { whenText } from "./library-time.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entry = (n: number, title: string, openedAt: number, editedAt: number | null = null): LibraryEntry =>
  ({ id: id(n), title, openedAt, editedAt, revision: 0 });
const rows = [entry(1, "banana plan", 30, 5), entry(2, "Apple notes", 10, 50), entry(3, "cherry", 20, null), entry(4, "Äpfel", 20, 5)];

test("sorting is by last opened, last edited or title, with the ID as a stable tie-break", () => {
  assert.deepEqual(sortEntries(rows, "opened").map(row => row.id), [id(1), id(3), id(4), id(2)]);
  assert.deepEqual(sortEntries(rows, "edited").map(row => row.id), [id(2), id(1), id(4), id(3)]);
  assert.deepEqual(sortEntries(rows, "title").map(row => row.title), ["Äpfel", "Apple notes", "banana plan", "cherry"]);
  const ties = [entry(9, "same", 1), entry(7, "same", 1), entry(8, "same", 1)];
  for (const sort of ["opened", "edited", "title"] as const) {
    assert.deepEqual(sortEntries(ties, sort).map(row => row.id), [id(7), id(8), id(9)]);
    assert.deepEqual(sortEntries([...ties].reverse(), sort).map(row => row.id), [id(7), id(8), id(9)]);
  }
  assert.deepEqual(rows.map(row => row.id), [id(1), id(2), id(3), id(4)]); // input is not mutated
});

test("search is case-insensitive over titles and ignores surrounding space", () => {
  assert.deepEqual(searchEntries(rows, "  APPLE ").map(row => row.id), [id(2)]);
  assert.deepEqual(searchEntries(rows, "an").map(row => row.id), [id(1)]);
  assert.deepEqual(searchEntries(rows, "").length, 4);
  assert.deepEqual(searchEntries(rows, "zzz"), []);
  assert.deepEqual(searchEntries(rows, id(1)), []); // IDs aren't searchable; titles only
});

test("pages are 50 by default and report where the next one starts", () => {
  const many = Array.from({ length: 120 }, (_, n) => entry(n, "T" + n, n));
  const first = pageEntries(many);
  assert.equal(first.entries.length, libraryLimits.page);
  assert.equal(first.nextOffset, 50);
  assert.equal(first.total, 120);
  assert.equal(pageEntries(many, 100).nextOffset, undefined);
  assert.equal(pageEntries(many, 100).entries.length, 20);
});

test("cached titles collapse whitespace and are capped", () => {
  assert.equal(cachedTitle("  a \n b  "), "a b");
  assert.equal(cachedTitle(""), "Untitled");
  assert.equal(cachedTitle("x".repeat(500)).length, libraryLimits.title);
});

test("add by link accepts a canonical board address or ID and refuses everything else", () => {
  const origin = "https://jam.example.test";
  assert.equal(boardIdFromLink(id(1), origin), id(1));
  assert.equal(boardIdFromLink(` ${origin}/b/${id(1)} `, origin), id(1));
  assert.equal(boardIdFromLink(`${origin}/b/${id(1)}/`, origin), id(1));
  for (const bad of [`${origin}/#view=${id(1)}.${"a".repeat(64)}`, `${origin}/b/${id(1)}#view=x`, `https://other.test/b/${id(1)}`,
    `${origin}/b/not-an-id`, `${origin}/b/${id(1)}/extra`, `https://user:pw@jam.example.test/b/${id(1)}`, "", "javascript:alert(1)", id(1) + "x"]) {
    assert.equal(boardIdFromLink(bad, origin), undefined, bad);
  }
});

test("row times read as relative text", () => {
  const now = Date.UTC(2026, 11, 22, 12, 0, 0);
  assert.equal(whenText(null, now), "unknown");
  assert.equal(whenText(now - 10_000, now), "just now");
  assert.equal(whenText(now - 5 * 60_000, now), "5 min ago");
  assert.equal(whenText(now - 3 * 3_600_000, now), "3 h ago");
  assert.equal(whenText(now - 30 * 3_600_000, now), "yesterday");
  assert.equal(whenText(now - 3 * 86_400_000, now), "3 days ago");
});
