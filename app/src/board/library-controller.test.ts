import assert from "node:assert/strict";
import test from "node:test";
import { LibraryError, type LibraryService } from "./library-client.ts";
import { libraryController, type Recent } from "./library-controller.ts";
import { libraryCache, sessionProof } from "./library-cache.ts";
import { sortEntries, searchEntries, pageEntries, type LibraryEntry } from "./library-model.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entry = (n: number, title: string, openedAt = n): LibraryEntry => ({ id: id(n), title, openedAt, editedAt: openedAt, revision: n });
const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key) };
};

// A faithful in-memory stand-in for the Worker: it applies the same shared sort, search and paging.
function fakeServer(libraryId = "library-a", initial: LibraryEntry[] = []) {
  const server = {
    libraryId, entries: [...initial], removed: new Set<string>(), down: undefined as LibraryError | undefined, calls: [] as string[],
    unavailable: new Set<string>(), rejectRename: undefined as LibraryError | undefined, imported: [] as string[][],
  };
  const guard = (name: string) => { server.calls.push(name); if (server.down) throw server.down; };
  const service: LibraryService = {
    async list({ sort, query, offset }) {
      guard("list");
      const found = searchEntries(sortEntries(server.entries, sort), query);
      return { libraryId: server.libraryId, serverTime: 1, ...pageEntries(found, offset) };
    },
    async open(boardId) {
      guard("open");
      const seen = server.entries.find(row => row.id === boardId);
      if (!seen) server.entries.push(entry(Number(boardId.slice(-12)), "Added " + boardId.slice(-3)));
      return { outcome: seen ? "present" : "added", entry: { id: boardId, title: "Added", revision: 0, editedAt: null } };
    },
    async refresh(ids) {
      guard("refresh");
      return ids.map(boardId => server.unavailable.has(boardId) ? { id: boardId, state: "unavailable" as const }
        : { id: boardId, state: "ok" as const, title: server.entries.find(row => row.id === boardId)!.title + " (live)", revision: 9, editedAt: 99 });
    },
    async remove(boardId) { guard("remove"); server.removed.add(boardId); server.entries = server.entries.filter(row => row.id !== boardId); },
    async restore(boardId) { guard("restore"); server.removed.delete(boardId); server.entries.push(entry(Number(boardId.slice(-12)), "Restored")); },
    async rename(_boardId, title, base) {
      guard("rename");
      if (server.rejectRename) throw server.rejectRename;
      return { title, revision: base + 1, editedAt: 500 };
    },
    async import(ids) { guard("import"); server.imported.push(ids); return { added: ids.length - 1, present: 0, removed: 0, skipped: 1, full: 0 }; },
  };
  return { server, service };
}

function setup(server = fakeServer("library-a", [entry(1, "Alpha"), entry(2, "Bravo"), entry(3, "Charlie")]), recents: Recent[] = [], storage = memory(),
  session = sessionProof(), more: Partial<Parameters<typeof libraryController>[0]> = {}) {
  let cleared = 0;
  const controller = libraryController({
    session, ...more,
    service: server.service, storage, origin: "https://jam.example.test", browserRecents: () => recents,
    clearBrowserRecents: () => { cleared++; recents = []; }, now: () => 1_000, requestId: () => "request-1",
  });
  return { ...server, storage, controller, cleared: () => cleared, state: controller.state };
}

test("load shows the server list, caches it and then applies live titles and unavailable rows", async () => {
  const fixture = setup();
  fixture.server.unavailable.add(id(2));
  assert.equal(fixture.state().phase, "loading");
  await fixture.controller.load();
  await new Promise(resolve => setTimeout(resolve, 0)); // the visible-row refresh follows the list
  const state = fixture.state();
  assert.equal(state.phase, "ready");
  assert.deepEqual(state.rows.map(row => row.title), ["Charlie (live)", "Bravo", "Alpha (live)"]);
  assert.deepEqual(libraryCache(fixture.storage).read()?.entries.map(row => row.title).sort(), ["Alpha (live)", "Bravo", "Charlie (live)"]);
  assert.equal(state.rows.find(row => row.id === id(2))?.unavailable, true);
  assert.equal(state.syncedAt, 1_000);
  assert.equal(state.fromCache, false);
  assert.equal(libraryCache(fixture.storage).read()?.entries.length, 3);
});

test("a second clean client with the same library discovers the same documents with no URL", async () => {
  const shared = fakeServer("library-a", [entry(1, "Alpha"), entry(2, "Bravo")]);
  const laptop = setup(shared), phone = setup(shared);
  await laptop.controller.load();
  await phone.controller.load();
  assert.deepEqual(phone.state().rows.map(row => row.id), laptop.state().rows.map(row => row.id));
  assert.equal(phone.state().libraryId, "library-a");
});

test("sign-in loss never shows a cached list that might belong to someone else", async () => {
  const fixture = setup();
  await fixture.controller.load();
  assert.ok(fixture.state().rows.length);
  fixture.server.down = new LibraryError("signin", 403, "Sign in again to see My documents.");
  await fixture.controller.load();
  const state = fixture.state();
  assert.equal(state.phase, "signin");
  assert.deepEqual(state.rows, []);
  assert.equal(state.fromCache, false);
  assert.match(state.message!, /Sign in again/);
});

test("offline shows the saved list, marked stale, searched and sorted on this device", async () => {
  const fixture = setup();
  await fixture.controller.load();
  fixture.server.down = new LibraryError("offline", 0, "Can’t reach My documents.");
  await fixture.controller.load({ query: "ARL", sort: "title" });
  const state = fixture.state();
  assert.equal(state.phase, "offline");
  assert.equal(state.fromCache, true);
  assert.deepEqual(state.rows.map(row => row.id), [id(3)]);
  assert.equal(state.syncedAt, 1_000);
  assert.match(state.message!, /last list saved on this device.*out of date/);
  await fixture.controller.load({ query: "", sort: "title" });
  assert.deepEqual(fixture.state().rows.map(row => row.title), ["Alpha (live)", "Bravo (live)", "Charlie (live)"]);
  // A server error with no saved list is an error with a retry, not an empty library.
  const cold = setup();
  cold.server.down = new LibraryError("server", 503, "My documents is unavailable. Try again shortly.");
  await cold.controller.load();
  assert.equal(cold.state().phase, "error");
  assert.deepEqual(cold.state().rows, []);
  assert.equal(cold.state().fromCache, false);
});

test("another Access user on the same browser never sees the previous list, online or offline", async () => {
  const storage = memory();
  const alice = setup(fakeServer("library-alice", [entry(1, "Alice confidential")]), [], storage);
  await alice.controller.load();
  const bob = setup(fakeServer("library-bob", [entry(2, "Bob plan")]), [], storage);
  await bob.controller.load();
  assert.deepEqual(bob.state().rows.map(row => row.id), [id(2)]);
  assert.equal([...storage.data.values()].some(value => value.includes("Alice confidential")), false);
  bob.server.down = new LibraryError("offline", 0, "offline");
  await bob.controller.load();
  assert.equal(JSON.stringify(bob.state()).includes("Alice confidential"), false);
  assert.equal(libraryCache(storage).read()?.libraryId, "library-bob");
});

test("remove waits for the Worker, offers Undo, and Undo restores through the server", async () => {
  const fixture = setup();
  await fixture.controller.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  const before = fixture.state().rows.length;
  const pending = fixture.controller.remove(id(2));
  assert.equal(fixture.state().rows.find(row => row.id === id(2))?.busy, "remove"); // not removed before acknowledgement
  await pending;
  assert.equal(fixture.state().rows.length, before - 1);
  assert.deepEqual(fixture.state().notice?.undo, { id: id(2), title: "Bravo (live)" });
  assert.match(fixture.state().notice!.text, /drawing, its links and other people’s lists are unchanged/);
  assert.equal(libraryCache(fixture.storage).read()?.entries.some(row => row.id === id(2)), false);
  await fixture.controller.undo();
  assert.equal(fixture.state().rows.length, before);
  assert.equal(fixture.state().notice?.undo, undefined);
  assert.match(fixture.state().notice!.text, /restored/);
});

test("a failed remove keeps the row and says nothing changed", async () => {
  const fixture = setup();
  await fixture.controller.load();
  fixture.server.down = new LibraryError("server", 503, "down");
  await fixture.controller.remove(id(1));
  assert.ok(fixture.state().rows.some(row => row.id === id(1)));
  assert.equal(fixture.state().rows.find(row => row.id === id(1))?.busy, undefined);
  assert.match(fixture.state().errors[id(1)], /Nothing changed/);
  assert.equal(fixture.state().notice, undefined);
});

test("rename commits only after the Worker answers and reports conflicts without overwriting", async () => {
  const fixture = setup();
  await fixture.controller.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(await fixture.controller.rename(id(2), "   "), false);
  assert.match(fixture.state().errors[id(2)], /1 to 200/);
  assert.equal(await fixture.controller.rename(id(2), "x".repeat(201)), false);
  assert.equal(await fixture.controller.rename(id(2), "  Bravo two "), true);
  assert.equal(fixture.state().rows.find(row => row.id === id(2))?.title, "Bravo two");
  assert.equal(fixture.state().errors[id(2)], undefined);
  fixture.server.rejectRename = new LibraryError("conflict", 409, "changed", { revision: 12, title: "Edited elsewhere" });
  assert.equal(await fixture.controller.rename(id(2), "Mine"), false);
  const row = fixture.state().rows.find(item => item.id === id(2))!;
  assert.deepEqual([row.title, row.revision, row.busy], ["Edited elsewhere", 12, undefined]); // adopts live values
  assert.match(fixture.state().errors[id(2)], /changed and is now “Edited elsewhere”.*rename again to replace/);
  fixture.server.rejectRename = new LibraryError("missing", 404, "gone");
  assert.equal(await fixture.controller.rename(id(2), "Mine"), false);
  assert.equal(fixture.state().rows.find(item => item.id === id(2))?.unavailable, true);
});

test("add by link refuses review links and unrelated text before any request", async () => {
  const fixture = setup();
  await fixture.controller.load();
  const calls = fixture.server.calls.length;
  const review = await fixture.controller.addLink(`https://jam.example.test/#view=${id(7)}.${"a".repeat(64)}`);
  assert.equal(review.ok, false);
  assert.match(String((review as { message?: string }).message), /review link/);
  assert.equal((await fixture.controller.addLink("hello")).ok, false);
  assert.equal(fixture.server.calls.length, calls);
  assert.equal((await fixture.controller.addLink(`https://jam.example.test/b/${id(9)}`)).ok, true);
  assert.ok(fixture.state().rows.some(row => row.id === id(9)));
});

test("importing old browser recents is explicit, counted, and belongs to one account", async () => {
  const recents = [{ id: id(1), title: "Alpha" }, { id: id(5), title: "Echo" }, { id: id(6), title: "Foxtrot" }];
  const first = setup(undefined, recents);
  await first.controller.load();
  assert.deepEqual(first.state().recents, { state: "unclaimed", count: 3 });
  assert.deepEqual(first.server.imported, []); // loading never imports
  await first.controller.importRecents();
  assert.deepEqual(first.server.imported, [[id(1), id(5), id(6)]]);
  assert.match(first.state().notice!.text, /2 added.*1 skipped \(not found or not editable by your account\)/);
  // A different account on the same profile is told the recents are not theirs and can't import them.
  const other = setup(fakeServer("library-b", [entry(1, "Alpha")]), recents, first.storage);
  await other.controller.load();
  assert.deepEqual(other.state().recents, { state: "other", count: 3 });
  await other.controller.importRecents();
  assert.deepEqual(other.server.imported, []);
  other.controller.clearOldRecents();
  assert.equal(other.cleared(), 1);
  assert.equal(other.state().recents.state, "none");
});

test("a stale response from an earlier search never replaces a newer one", async () => {
  const fixture = setup();
  const release: (() => void)[] = [];
  const list = fixture.service.list;
  fixture.service.list = async options => {
    const result = await list(options);
    if (options.query === "slow") await new Promise<void>(resolve => release.push(resolve));
    return result;
  };
  const slow = fixture.controller.load({ query: "slow" });
  await new Promise(resolve => setTimeout(resolve, 0));
  await fixture.controller.load({ query: "Alpha" });
  release.forEach(resolve => resolve());
  await slow;
  assert.equal(fixture.state().query, "Alpha");
  assert.deepEqual(fixture.state().rows.map(row => row.id), [id(1)]);
});

// A previous account left its titles on this profile. A new page load has proven nothing yet.
function leftBehind() {
  const storage = memory();
  libraryCache(storage).write("library-previous", [entry(7, "Previous account secret plan")], 500);
  return storage;
}

for (const [label, failure] of [
  ["a network error", new LibraryError("offline", 0, "Can’t reach My documents.")],
  ["a 5xx", new LibraryError("server", 503, "My documents is unavailable. Try again shortly.")],
] as const) {
  test(`a clean load never shows the last account's saved titles during ${label}`, async () => {
    const storage = leftBehind();
    const fixture = setup(undefined, [], storage);
    fixture.server.down = failure;
    await fixture.controller.load();
    const state = fixture.state();
    assert.equal(state.phase, "error");
    assert.deepEqual(state.rows, []);
    assert.equal(state.fromCache, false);
    assert.equal(state.syncedAt, undefined);
    assert.equal(state.libraryId, undefined);
    assert.doesNotMatch(JSON.stringify(state), /Previous account/);
    // Searching and sorting offline can't surface them either.
    await fixture.controller.load({ query: "secret", sort: "title" });
    assert.deepEqual(fixture.state().rows, []);
  });
}

test("a verified session may show its own saved titles offline or on a 5xx", async () => {
  const fixture = setup();
  await fixture.controller.load();
  for (const failure of [new LibraryError("offline", 0, "x"), new LibraryError("server", 502, "x")]) {
    fixture.server.down = failure;
    await fixture.controller.load();
    assert.equal(fixture.state().phase, "offline");
    assert.equal(fixture.state().fromCache, true);
    assert.equal(fixture.state().rows.length, 3);
  }
});

test("a verified session never shows another library's saved list, and a lost sign-in ends the proof", async () => {
  // Same page: signed in as B, but the profile still holds A's saved list.
  const storage = leftBehind();
  const session = sessionProof();
  const b = setup(fakeServer("library-b", [entry(1, "Beta")]), [], storage, session);
  await b.controller.load(); // B's answer replaces A's saved titles and proves B
  assert.equal(libraryCache(storage).read()?.libraryId, "library-b");
  b.server.down = new LibraryError("signin", 403, "Sign in again to see My documents.");
  await b.controller.load();
  assert.equal(session.current(), undefined);
  // The same page now fails to reach the server: B's own list is no longer provable either.
  b.server.down = new LibraryError("offline", 0, "x");
  await b.controller.load();
  assert.equal(b.state().phase, "error");
  assert.deepEqual(b.state().rows, []);
});

test("a saved list for a different library than the verified one is not shown", async () => {
  const storage = memory();
  const session = sessionProof();
  session.verify("library-a");
  libraryCache(storage).write("library-other", [entry(9, "Other person")], 1);
  const fixture = setup(undefined, [], storage, session);
  fixture.server.down = new LibraryError("offline", 0, "x");
  await fixture.controller.load();
  assert.equal(fixture.state().phase, "error");
  assert.deepEqual(fixture.state().rows, []);
});

function deleting(answer: () => Promise<void>) {
  const gone: string[] = [];
  const fixture = setup(undefined, [], memory(), sessionProof(), { deleteCloud: answer, onDeleted: boardId => gone.push(boardId) });
  return { ...fixture, gone };
}

test("delete keeps the row until the Worker confirms, then forgets it with no Undo, even if a stale list arrives", async () => {
  let confirm!: () => void;
  const fixture = deleting(() => new Promise(resolve => { confirm = resolve; }));
  await fixture.controller.load();
  const pending = fixture.controller.deleteDrawing(id(2));
  assert.equal(fixture.state().rows.find(row => row.id === id(2))?.busy, "delete");
  assert.deepEqual(fixture.gone, []);
  confirm();
  assert.deepEqual(await pending, { ok: true });
  assert.deepEqual(fixture.gone, [id(2)]);
  assert.equal(fixture.server.calls.includes("remove"), false, "deleting is not removing");
  assert.equal(fixture.state().notice?.undo, undefined);
  assert.match(fixture.state().notice!.text, /deleted for everyone/);
  // The fake server still lists it, like a page that was already on its way.
  await fixture.controller.load();
  assert.deepEqual(fixture.state().rows.map(row => row.id).sort(), [id(1), id(3)]);
  assert.equal(fixture.state().total, 2);
  assert.equal(libraryCache(fixture.storage).read()?.entries.some(row => row.id === id(2)), false);
});

test("a refused deletion says nothing was deleted, and an unanswered one never claims that", async () => {
  for (const [status, expected] of [[403, /Only the person.*Nothing was deleted/], [0, /may or may not be gone/], [503, /may or may not be gone/]] as const) {
    const fixture = deleting(async () => { throw Object.assign(new Error("Only the person who created this drawing can delete it."), { status }); });
    await fixture.controller.load();
    const result = await fixture.controller.deleteDrawing(id(2));
    assert.equal(result.ok, false);
    assert.match((result as { message: string }).message, expected);
    assert.deepEqual(fixture.gone, []);
    const row = fixture.state().rows.find(item => item.id === id(2));
    assert.ok(row && !row.busy);
  }
});

test("someone else's deletion shows as Deleted, can't be deleted again and can only be removed", async () => {
  const fixture = setup();
  fixture.service.refresh = async ids => ids.map(boardId => boardId === id(2) ? { id: boardId, state: "deleted" as const }
    : { id: boardId, state: "ok" as const, title: "Live", revision: 9, editedAt: 99, canDelete: boardId === id(1) });
  await fixture.controller.load();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(fixture.state().rows.map(row => [row.id, !!row.deleted, row.canDelete]).sort(),
    [[id(1), false, true], [id(2), true, false], [id(3), false, false]]);
  await fixture.controller.remove(id(2));
  assert.match(fixture.state().notice!.text, /already deleted/);
  assert.equal(fixture.state().notice?.undo, undefined);
});
