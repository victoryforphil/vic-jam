import assert from "node:assert/strict";
import test from "node:test";
import { libraryLimits, type LibraryPage } from "../../app/src/board/library-model.ts";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { createBoard } from "../../app/src/board/model.ts";
import { startWebRuntime } from "./web-runtime.ts";

type Runtime = Awaited<ReturnType<typeof startWebRuntime>>;
const issuer = "https://vic-jam-synthetic.cloudflareaccess.com";
const digest = async (value: string) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).toString("hex");

function person(runtime: Runtime, auth?: string, extra: Record<string, string> = {}) {
  async function call(path: string, method = "GET", body?: object, headers: Record<string, string> = {}) {
    const sent = new Headers({ Origin: runtime.url, ...extra, ...headers });
    if (auth) sent.set("Cf-Access-Jwt-Assertion", auth);
    if (body && !sent.has("Content-Type")) sent.set("Content-Type", "application/json");
    const response = await fetch(runtime.url + path, { method, headers: sent, body: body && JSON.stringify(body) });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return { status: response.status, data: await response.json() as any };
  }
  return {
    call,
    async create(title: string) {
      const board = createBoard(title);
      assert.equal((await call(`/api/boards/${board.id}/edit`, "POST", { board })).status, 201);
      return board;
    },
    open: (id: string) => call("/api/library/entries", "POST", { id }),
    async list(query = "") {
      const response = await call("/api/library" + query);
      assert.equal(response.status, 200);
      return response.data as LibraryPage;
    },
    async titles(query = "") { return (await this.list(query)).entries.map(entry => entry.title); },
  };
}

test("My documents: one subject on two clean clients, other users isolated", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const laptop = person(runtime, await runtime.assertion("alice-synthetic"));
  const phone = person(runtime, await runtime.assertion("alice-synthetic")); // another session, same Access subject
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));

  const heron = await laptop.create("Santa Cruz Heron");
  assert.equal((await laptop.open(heron.id)).data.outcome, "added");
  assert.equal((await laptop.open(heron.id)).data.outcome, "present");
  const kelp = await laptop.create("Kelp survey");
  await laptop.open(kelp.id);

  // A second clean client discovers the boards without a URL, in last-opened order, with times.
  const found = await phone.list();
  assert.deepEqual(found.entries.map(entry => entry.title), ["Kelp survey", "Santa Cruz Heron"]);
  assert.equal(found.total, 2);
  assert.ok(found.entries.every(entry => entry.openedAt > 0 && entry.editedAt! > 0 && entry.revision === 0));
  assert.match(found.libraryId, /^[0-9a-f-]{36}$/);
  assert.equal((await laptop.list()).libraryId, found.libraryId);

  // Another person sees nothing, has a different opaque ID, and can't touch Alice's pointers.
  const other = await bob.list();
  assert.deepEqual(other.entries, []);
  assert.notEqual(other.libraryId, found.libraryId);
  assert.equal((await bob.call(`/api/library/entries/${heron.id}`, "DELETE")).status, 200);
  assert.deepEqual(await phone.titles(), ["Kelp survey", "Santa Cruz Heron"]);
  assert.equal((await bob.call(`/api/library/entries/${heron.id}/restore`, "POST", {})).status, 404);
  const peek = await bob.call("/api/library/refresh", "POST", { ids: [heron.id, kelp.id] });
  assert.deepEqual(peek.data.rows, [{ id: heron.id, state: "unlisted" }, { id: kelp.id, state: "unlisted" }]);
  const rename = await bob.call(`/api/library/entries/${heron.id}/title`, "PUT", { title: "Mine now", baseRevision: 0, requestId: "bob-1" });
  assert.equal(rename.status, 404);
  assert.equal((await laptop.call(`/api/boards/${heron.id}/edit`)).data.board.title, "Santa Cruz Heron");
  // Bob can still add a link board by its address, as /edit already allows, but only to his own list.
  assert.equal((await bob.open(kelp.id)).data.outcome, "added");
  assert.deepEqual(await bob.titles(), ["Kelp survey"]);
  assert.equal((await phone.list()).total, 2);
});

test("My documents: missing, expired, wrong audience or issuer and spoofed headers fail closed", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const board = await alice.create("Synthetic plan");
  await alice.open(board.id);
  const spoof = { "Cf-Access-Authenticated-User-Email": "alice@example.invalid", "Cf-Access-Authenticated-User-Id": "alice-synthetic",
    "X-Forwarded-User": "alice-synthetic", Cookie: "CF_Authorization=alice-synthetic" };
  const owner = await runtime.assertion("alice-synthetic");
  const bad: [string, ReturnType<typeof person>][] = [
    ["missing", person(runtime)],
    ["spoofed headers only", person(runtime, undefined, spoof)],
    ["expired", person(runtime, await runtime.assertion("alice-synthetic", undefined, { expires: Math.floor(Date.now() / 1000) - 120 }))],
    ["wrong audience", person(runtime, await runtime.assertion("alice-synthetic", "other-app"))],
    ["wrong issuer", person(runtime, await runtime.assertion("alice-synthetic", undefined, { issuer: "https://elsewhere.cloudflareaccess.com" }))],
    ["malformed", person(runtime, "not.a.jwt")],
    ["owner token as identity", person(runtime, undefined, { Authorization: "Bearer " + newOwnerToken() })],
  ];
  for (const [name, client] of bad) {
    for (const [path, method, body] of [
      ["/api/library", "GET"], ["/api/library?sort=title", "GET"], ["/api/library/entries", "POST", { id: board.id }],
      ["/api/library/import", "POST", { ids: [board.id] }], ["/api/library/refresh", "POST", { ids: [board.id] }],
      [`/api/library/entries/${board.id}`, "DELETE"], [`/api/library/entries/${board.id}/restore`, "POST", {}],
      [`/api/library/entries/${board.id}/title`, "PUT", { title: "X", baseRevision: 0, requestId: "r1" }],
    ] as [string, string, object?][]) {
      const response = await client.call(path, method, body);
      assert.equal(response.status, 403, `${name} ${method} ${path}`);
      assert.equal(response.data.entries, undefined, name);
      assert.doesNotMatch(JSON.stringify(response.data), /Synthetic plan/, name);
    }
  }
  // A valid assertion wins over spoofed identity headers for another user.
  const bob = person(runtime, await runtime.assertion("bob-synthetic"), spoof);
  assert.deepEqual(await bob.titles(), []);
  assert.deepEqual(await person(runtime, owner).titles(), ["Synthetic plan"]);
  assert.equal(JSON.stringify(await alice.list()).includes("Bearer"), false);
});

test("My documents: origin handling", { timeout: 30_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const auth = await runtime.assertion("alice-synthetic");
  const alice = person(runtime, auth);
  const board = await alice.create("Synthetic plan");
  for (const origin of ["https://evil.example", "null", ""]) {
    const response = await fetch(runtime.url + "/api/library/entries", { method: "POST", body: JSON.stringify({ id: board.id }),
      headers: { "Cf-Access-Jwt-Assertion": auth, "Content-Type": "application/json", ...(origin && { Origin: origin }) } });
    assert.equal(response.status, 403, origin || "no origin");
  }
  assert.equal((await alice.call("/api/library/entries", "POST", { id: board.id }, { "Content-Type": "text/plain" })).status, 400);
  assert.deepEqual(await alice.titles(), []);
  const method = await alice.call("/api/library", "POST", {});
  assert.equal(method.status, 405);
});

test("My documents: remove is a tombstone; only explicit opens restore; background refresh never does", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));
  const board = await alice.create("Synthetic plan");
  await alice.open(board.id);
  await bob.open(board.id);

  assert.equal((await alice.call(`/api/library/entries/${board.id}`, "DELETE")).status, 200);
  assert.equal((await alice.call(`/api/library/entries/${board.id}`, "DELETE")).status, 200); // idempotent
  assert.deepEqual(await alice.titles(), []);
  assert.deepEqual(await bob.titles(), ["Synthetic plan"]);
  // The board is untouched and still opens for everyone who could.
  assert.equal((await alice.call(`/api/boards/${board.id}/edit`)).data.board.title, "Synthetic plan");
  assert.equal((await bob.call(`/api/boards/${board.id}/edit`)).status, 200);

  // Background work: a refresh and an import can't bring it back.
  assert.deepEqual((await alice.call("/api/library/refresh", "POST", { ids: [board.id] })).data.rows, [{ id: board.id, state: "unlisted" }]);
  assert.deepEqual((await alice.call("/api/library/import", "POST", { ids: [board.id] })).data,
    { added: 0, present: 0, removed: 1, skipped: 0, full: 0 });
  assert.deepEqual(await alice.titles(), []);

  // Undo and an explicit open both restore.
  assert.equal((await alice.call(`/api/library/entries/${board.id}/restore`, "POST", {})).data.outcome, "restored");
  assert.deepEqual(await alice.titles(), ["Synthetic plan"]);
  assert.equal((await alice.call(`/api/library/entries/${board.id}/restore`, "POST", {})).data.outcome, "present");
  await alice.call(`/api/library/entries/${board.id}`, "DELETE");
  assert.equal((await alice.open(board.id)).data.outcome, "restored");
  assert.deepEqual(await alice.titles(), ["Synthetic plan"]);
});

test("My documents: titles refresh from the board, rename uses revision checks", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const board = await alice.create("Synthetic plan");
  await alice.open(board.id);
  const before = (await alice.list()).entries[0];

  // A later save from an editor changes the title; a passive refresh updates the cache, not the order or visibility.
  const edited = { ...board, title: "Edited elsewhere", revision: 1 };
  assert.equal((await alice.call(`/api/boards/${board.id}/edit`, "PUT", { board: edited, baseRevision: 0, requestId: "save-1" })).status, 200);
  const refreshed = await alice.call("/api/library/refresh", "POST", { ids: [board.id] });
  assert.equal(refreshed.data.rows[0].title, "Edited elsewhere");
  const after = (await alice.list()).entries[0];
  assert.equal(after.title, "Edited elsewhere");
  assert.equal(after.openedAt, before.openedAt);
  assert.ok(after.editedAt! >= before.editedAt!);

  // Rename: stale base is a conflict that reports the live title and writes nothing.
  const title = (id: string, body: object) => alice.call(`/api/library/entries/${id}/title`, "PUT", body);
  const stale = await title(board.id, { title: "Mine", baseRevision: 0, requestId: "rename-1" });
  assert.equal(stale.status, 409);
  assert.deepEqual([stale.data.revision, stale.data.title], [1, "Edited elsewhere"]);
  assert.equal((await alice.call(`/api/boards/${board.id}/edit`)).data.board.title, "Edited elsewhere");
  // Validation: empty, too long, bad request ID, bad base.
  for (const body of [{ title: "  ", baseRevision: 1, requestId: "a" }, { title: "x".repeat(libraryLimits.title + 1), baseRevision: 1, requestId: "a" },
    { title: "Fine", baseRevision: 1, requestId: "no spaces" }, { title: "Fine", baseRevision: -1, requestId: "a" }, { title: 4, baseRevision: 1, requestId: "a" }]) {
    assert.equal((await title(board.id, body)).status, 400, JSON.stringify(body));
  }
  const renamed = await title(board.id, { title: "  Harbor plan  ", baseRevision: 1, requestId: "rename-2" });
  assert.equal(renamed.status, 200);
  assert.deepEqual([renamed.data.title, renamed.data.revision], ["Harbor plan", 2]);
  const live = (await alice.call(`/api/boards/${board.id}/edit`)).data.board;
  assert.deepEqual([live.title, live.revision], ["Harbor plan", 2]);
  assert.deepEqual(await alice.titles(), ["Harbor plan"]);
  // An editor still holding revision 1 hits the existing stale-revision recovery, never a silent overwrite.
  const stalePut = await alice.call(`/api/boards/${board.id}/edit`, "PUT", { board: { ...live, title: "Late edit", revision: 2 }, baseRevision: 1, requestId: "save-2" });
  assert.equal(stalePut.status, 409);
  // Same title is a no-op; unlisted boards can't be renamed through the library.
  assert.equal((await title(board.id, { title: "Harbor plan", baseRevision: 2, requestId: "rename-3" })).data.revision, 2);
  const loose = await alice.create("Never opened");
  assert.equal((await title(loose.id, { title: "Nope", baseRevision: 0, requestId: "rename-4" })).status, 404);
});

test("My documents: add by link and import only accept boards this identity can open", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));
  const link = await alice.create("Shared link board");
  // A private owner-token board, created by Alice, never enters anyone's library.
  const privateBoard = createBoard("Private owner board");
  const token = newOwnerToken();
  assert.equal((await alice.call(`/api/boards/${privateBoard.id}`, "POST", { board: privateBoard }, { Authorization: "Bearer " + token })).status, 201);
  const missing = crypto.randomUUID();

  assert.equal((await bob.open(privateBoard.id)).status, 404);
  assert.equal((await bob.open(missing)).status, 404);
  assert.equal((await bob.open("not-a-board")).status, 400);
  assert.equal((await bob.call("/api/library/entries", "POST", {})).status, 400);
  assert.equal((await bob.call("/api/library/import", "POST", { ids: ["x"] })).status, 400);
  assert.equal((await bob.call("/api/library/import", "POST", { ids: Array.from({ length: libraryLimits.batch + 1 }, () => crypto.randomUUID()) })).status, 400);
  // Import reports only counts, so a skipped ID can't be told apart as private versus missing.
  const imported = await bob.call("/api/library/import", "POST", { ids: [link.id, link.id, privateBoard.id, missing] });
  assert.deepEqual(imported.data, { added: 1, present: 0, removed: 0, skipped: 2, full: 0 });
  assert.deepEqual(await bob.titles(), ["Shared link board"]);
  assert.deepEqual((await bob.call("/api/library/import", "POST", { ids: [link.id] })).data, { added: 0, present: 1, removed: 0, skipped: 0, full: 0 });
  // The pointer holds no grant: nothing but ID, title and times is returned.
  assert.deepEqual(Object.keys((await bob.list()).entries[0]).sort(), ["editedAt", "id", "openedAt", "revision", "title"]);
  // Existing private authorization is unchanged: the owner token still works, an Access user alone does not.
  assert.equal((await alice.call(`/api/boards/${privateBoard.id}`, "GET", undefined, { Authorization: "Bearer " + token })).status, 200);
  assert.equal((await alice.call(`/api/boards/${privateBoard.id}/edit`)).status, 403);
  assert.deepEqual(await alice.titles(), []);
});

test("My documents: pages, search, sort and the entry cap", { timeout: 90_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const auth = await runtime.assertion("alice-synthetic");
  const alice = person(runtime, auth);
  const { LIBRARIES } = await runtime.bindings<{ LIBRARIES: { getByName(name: string): any } }>();
  const library = LIBRARIES.getByName(await digest(JSON.stringify([issuer, "alice-synthetic"])));
  const seen = (index: number) => ({ title: `Board ${String(index).padStart(3, "0")}`, revision: 0, updatedAt: 1_000 + index });
  for (let index = 0; index < 55; index++) await library.add(crypto.randomUUID(), seen(index), 10_000 + index);
  await library.add(crypto.randomUUID(), { title: "ünïcode Zebra", revision: 3, updatedAt: 99_000 }, 1);

  const first = await alice.list();
  assert.equal(first.entries.length, libraryLimits.page);
  assert.equal(first.total, 56);
  assert.equal(first.nextOffset, 50);
  assert.equal(first.entries[0].title, "Board 054"); // newest opened first
  const second = await alice.list("?offset=50");
  assert.equal(second.entries.length, 6);
  assert.equal(second.nextOffset, undefined);
  const ids = [...first.entries, ...second.entries].map(entry => entry.id);
  assert.equal(new Set(ids).size, 56); // no row repeats or is skipped across pages
  assert.equal(second.entries.at(-1)!.title, "ünïcode Zebra");
  // Search is case-insensitive, over every page, and paged on its own.
  assert.deepEqual(await alice.titles("?q=BOARD%2005"), ["Board 054", "Board 053", "Board 052", "Board 051", "Board 050"]);
  assert.deepEqual(await alice.titles("?q=ZEBRA"), ["ünïcode Zebra"]);
  assert.deepEqual(await alice.titles("?q=nothing-like-this"), []);
  // Sorts: edited newest first, title A to Z.
  assert.equal((await alice.list("?sort=edited")).entries[0].title, "ünïcode Zebra");
  const byTitle = await alice.list("?sort=title");
  assert.deepEqual(byTitle.entries.slice(0, 2).map(entry => entry.title), ["Board 000", "Board 001"]);
  assert.equal((await alice.call("/api/library?sort=random")).status, 400);
  assert.equal((await alice.call("/api/library?offset=-1")).status, 400);
  assert.equal((await alice.call("/api/library?offset=1.5")).status, 400);
  // Stable ties: two entries with identical times keep the same relative order on every call.
  const tieA = crypto.randomUUID(), tieB = crypto.randomUUID();
  await library.add(tieA, seen(500), 5), await library.add(tieB, seen(500), 5);
  const tied = (await alice.list("?q=Board%20500")).entries.map(entry => entry.id);
  assert.deepEqual(tied, [tieA, tieB].sort());
  assert.deepEqual((await alice.list("?q=Board%20500")).entries.map(entry => entry.id), tied);

  // Cap: the 501st active entry is refused; removing one makes room; tombstones don't count.
  let count = 58;
  while (count < libraryLimits.entries) { await library.add(crypto.randomUUID(), seen(count), 100 + count); count++; }
  const board = await alice.create("Over the cap");
  const full = await alice.open(board.id);
  assert.equal(full.status, 409);
  assert.equal(full.data.outcome, "full");
  assert.equal((await alice.list()).total, libraryLimits.entries);
  await alice.call(`/api/library/entries/${ids[0]}`, "DELETE");
  assert.equal((await alice.open(board.id)).data.outcome, "added");
  assert.equal((await alice.call(`/api/library/entries/${ids[0]}/restore`, "POST", {})).status, 409);
});

test("My documents: no public surface on the library object or the board room summary", { timeout: 30_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  // No route exposes the object, and unknown library paths fail closed.
  for (const path of ["/api/library/unknown", "/api/library/entries", "/api/library/entries/not-a-uuid", "/api/library/entries/x/title"]) {
    const response = await alice.call(path);
    assert.ok([400, 404, 405].includes(response.status), path + " " + response.status);
  }
  const anonymous = person(runtime);
  assert.equal((await anonymous.call("/api/library/entries/" + crypto.randomUUID(), "DELETE")).status, 403);
  // The object itself has no fetch surface, even for a holder of the binding.
  const { LIBRARIES } = await runtime.bindings<{ LIBRARIES: { getByName(name: string): any } }>();
  await assert.rejects(LIBRARIES.getByName("anything").fetch("https://library.test/"));
  // The cached title can be wrong only in the owner's own list: the room is the source of truth.
  const board = await alice.create("Source of truth");
  await alice.open(board.id);
  assert.equal(JSON.stringify(await alice.list()).includes("viewer"), false);
});
