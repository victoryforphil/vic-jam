import assert from "node:assert/strict";
import test from "node:test";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { imageId } from "../../app/src/board/image-data.ts";
import { createBoard, type Board } from "../../app/src/board/model.ts";
import { startWebRuntime } from "./web-runtime.ts";

// Disposable synthetic boards and identities only, served by a local Miniflare Worker.
type Runtime = Awaited<ReturnType<typeof startWebRuntime>>;
const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")]);

function person(runtime: Runtime, auth?: string, extra: Record<string, string> = {}) {
  async function call(path: string, method = "GET", body?: object | Blob, headers: Record<string, string> = {}) {
    const sent = new Headers({ Origin: runtime.url, ...extra, ...headers });
    if (auth) sent.set("Cf-Access-Jwt-Assertion", auth);
    if (body && !sent.has("Content-Type")) sent.set("Content-Type", body instanceof Blob ? "image/png" : "application/json");
    const response = await fetch(runtime.url + path, { method, headers: sent, body: body instanceof Blob ? body : body && JSON.stringify(body) });
    assert.equal(response.headers.get("Cache-Control"), "no-store", `${method} ${path}`);
    const text = await response.text();
    return { status: response.status, data: (text.startsWith("{") ? JSON.parse(text) : undefined) as any };
  }
  return {
    call,
    async create(title: string): Promise<Board> {
      const board = createBoard(title);
      assert.equal((await call(`/api/boards/${board.id}/edit`, "POST", { board })).status, 201);
      return board;
    },
    remove: (id: string, headers?: Record<string, string>) => call(`/api/boards/${id}/edit`, "DELETE", undefined, headers),
    read: (id: string) => call(`/api/boards/${id}/edit`),
  };
}

test("delete: only the verified creator can delete; everyone else is refused and nothing changes", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));
  const board = await alice.create("Synthetic harbor");
  // Bob is a signed-in editor of the link board: editing is not ownership.
  const edited = { ...board, revision: 1, title: "Edited by Bob" };
  assert.equal((await bob.call(`/api/boards/${board.id}/edit`, "PUT", { board: edited, baseRevision: 0, requestId: "bob-edit" })).status, 200);

  const spoof = { "Cf-Access-Authenticated-User-Email": "alice@example.invalid", "Cf-Access-Authenticated-User-Id": "alice-synthetic",
    "X-Forwarded-User": "alice-synthetic", Cookie: "CF_Authorization=alice-synthetic" };
  const denied: [string, ReturnType<typeof person>, Record<string, string>?][] = [
    ["editor who is not the creator", bob],
    ["no assertion", person(runtime)],
    ["spoofed identity headers only", person(runtime, undefined, spoof)],
    ["spoofed headers beside another valid identity", person(runtime, await runtime.assertion("bob-synthetic"), spoof)],
    ["expired assertion", person(runtime, await runtime.assertion("alice-synthetic", undefined, { expires: Math.floor(Date.now() / 1000) - 120 }))],
    ["wrong audience", person(runtime, await runtime.assertion("alice-synthetic", "other-app"))],
    ["wrong issuer", person(runtime, await runtime.assertion("alice-synthetic", undefined, { issuer: "https://elsewhere.cloudflareaccess.com" }))],
    ["owner token as identity", person(runtime, undefined, { Authorization: "Bearer " + newOwnerToken() })],
  ];
  for (const [name, client] of denied) {
    const response = await client.remove(board.id);
    assert.equal(response.status, 403, name);
    assert.notEqual(response.data.deleted, true, name);
  }
  // A cross-origin or origin-less request is refused even with the creator's valid assertion.
  const creator = await runtime.assertion("alice-synthetic");
  for (const origin of ["https://evil.example", "null", ""]) {
    const response = await fetch(runtime.url + `/api/boards/${board.id}/edit`, { method: "DELETE",
      headers: { "Cf-Access-Jwt-Assertion": creator, ...(origin && { Origin: origin }) } });
    assert.equal(response.status, 403, origin || "no origin");
  }
  // The board survived every attempt, unchanged.
  const still = await alice.read(board.id);
  assert.equal(still.status, 200);
  assert.equal(still.data.board.title, "Edited by Bob");

  // Unknown rooms report 404 and are not created by trying to delete them.
  const unknown = await alice.remove(createBoard().id);
  assert.equal(unknown.status, 404);

  const deleted = await alice.remove(board.id);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.deleted, true);
});

test("delete: private owner-token boards cannot be deleted by identity", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const token = newOwnerToken();
  const board = createBoard("Private synthetic");
  const created = await fetch(`${runtime.url}/api/boards/${board.id}`, { method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "Cf-Access-Jwt-Assertion": await runtime.assertion("alice-synthetic") },
    body: JSON.stringify({ board }) });
  assert.equal(created.status, 201);
  const response = await alice.remove(board.id);
  assert.equal(response.status, 403);
  // The bare-token route has no delete verb for the board itself.
  const bare = await fetch(`${runtime.url}/api/boards/${board.id}`, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
  assert.equal(bare.status, 405);
  const read = await fetch(`${runtime.url}/api/boards/${board.id}`, { headers: { Authorization: "Bearer " + token } });
  assert.equal(read.status, 200);
});

test("delete: tombstone answers 410 everywhere, nothing recreates the board, retry is idempotent", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const auth = await runtime.assertion("alice-synthetic");
  const alice = person(runtime, auth);
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));
  const board = await alice.create("Synthetic harbor");
  const asset = await imageId(await png.arrayBuffer());
  assert.equal((await alice.call(`/api/boards/${board.id}/edit/images/${asset}`, "PUT", png)).status, 201);
  assert.equal((await bob.call(`/api/boards/${board.id}/edit/images/${asset}`)).status, 200);
  // Bob's own library lists it before deletion, and may not delete it.
  await bob.call("/api/library/entries", "POST", { id: board.id });
  await alice.call("/api/library/entries", "POST", { id: board.id });
  const before = await bob.call("/api/library/refresh", "POST", { ids: [board.id] });
  assert.deepEqual(before.data.rows.map((row: any) => [row.state, row.canDelete]), [["ok", false]]);
  const mine = await alice.call("/api/library/refresh", "POST", { ids: [board.id] });
  assert.deepEqual(mine.data.rows.map((row: any) => [row.state, row.canDelete]), [["ok", true]]);

  assert.equal((await alice.remove(board.id)).status, 200);

  const edit = `/api/boards/${board.id}/edit`;
  const grant = "a".repeat(64);
  const bearer = { Authorization: "Bearer " + grant };
  const stale = { ...board, revision: 1 };
  const routes: [string, string, (object | Blob)?, Record<string, string>?][] = [
    [edit, "GET"], [edit, "PUT", { board: stale, baseRevision: 0, requestId: "stale-save" }],
    [edit, "POST", { board }], [`${edit}/images/${asset}`, "GET"], [`${edit}/images/${asset}`, "PUT", png],
    [`/api/boards/${board.id}`, "GET", undefined, bearer], [`/api/boards/${board.id}`, "POST", { board }, bearer],
    [`/api/boards/${board.id}`, "PUT", { board: stale, baseRevision: 0, requestId: "stale-bearer" }, bearer],
    [`/api/boards/${board.id}/viewer`, "GET", undefined, bearer], [`/api/boards/${board.id}/viewer`, "PUT", { viewerToken: "b".repeat(64) }, bearer],
    [`/api/boards/${board.id}/viewer`, "DELETE", undefined, bearer],
    [`/api/boards/${board.id}/graph`, "GET", undefined, bearer], [`/api/boards/${board.id}/agent`, "GET", undefined, bearer],
    [`/api/boards/${board.id}/agent`, "POST", { baseRevision: 0, requestId: "r1", actor: "Synthetic", reviewToken: "b".repeat(64), preview: false,
      edits: [{ type: "title", title: "Nope" }] }, bearer],
    [`/api/boards/${board.id}/images/${asset}`, "GET", undefined, bearer],
  ];
  for (const client of [alice, bob, person(runtime, auth)]) {
    for (const [path, method, body, headers] of routes) {
      const response = await client.call(path, method, body, headers);
      assert.equal(response.status, 410, `${method} ${path}`);
      assert.equal(response.data.deleted, true, `${method} ${path}`);
      assert.doesNotMatch(JSON.stringify(response.data), /harbor/i);
    }
  }
  // Retrying the delete after a lost response, or by anyone, is a distinct and safe 410.
  assert.equal((await alice.remove(board.id)).status, 410);
  assert.equal((await bob.remove(board.id)).status, 410);
  // The ID can never be recreated through the web route, even as a blank board.
  const blank = await alice.call(edit, "POST", { board: createBoard("Blank again", board.id) });
  assert.equal(blank.status, 410);
  assert.equal((await alice.read(board.id)).status, 410);

  // MCP: the stateless endpoint answers 410 before any tool runs.
  const mcp = await fetch(runtime.url + "/mcp", { method: "POST", headers: { Origin: runtime.url, "Cf-Access-Jwt-Assertion": auth,
    Authorization: "Bearer " + grant, "X-Vic-Jam-Board-ID": board.id, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  assert.equal(mcp.status, 410);
  assert.equal((await mcp.json() as any).code, "BOARD_DELETED");
});

test("delete: other people's My documents rows say Deleted and the creator's pointer is gone", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const alice = person(runtime, await runtime.assertion("alice-synthetic"));
  const bob = person(runtime, await runtime.assertion("bob-synthetic"));
  const kept = await alice.create("Kept");
  const gone = await alice.create("Going away");
  for (const board of [kept, gone]) {
    await alice.call("/api/library/entries", "POST", { id: board.id });
    await bob.call("/api/library/entries", "POST", { id: board.id });
  }
  assert.equal((await alice.remove(gone.id)).status, 200);
  const titles = async (who: typeof alice) => ((await who.call("/api/library")).data.entries as { title: string }[]).map(entry => entry.title);
  assert.deepEqual(await titles(alice), ["Kept"]);
  // Bob's pointer is not rewritten by the Worker. His next refresh shows a distinct deleted state.
  assert.deepEqual((await titles(bob)).sort(), ["Going away", "Kept"]);
  const refreshed = await bob.call("/api/library/refresh", "POST", { ids: [gone.id, kept.id] });
  assert.deepEqual(refreshed.data.rows.map((row: any) => [row.id, row.state]).sort(), [[gone.id, "deleted"], [kept.id, "ok"]].sort());
  // Opening or renaming a deleted drawing is 410, not "not found", and never re-adds it.
  const open = await bob.call("/api/library/entries", "POST", { id: gone.id });
  assert.equal(open.status, 410);
  const rename = await bob.call(`/api/library/entries/${gone.id}/title`, "PUT", { title: "Revived", baseRevision: 0, requestId: "late" });
  assert.equal(rename.status, 410);
  const imported = await bob.call("/api/library/import", "POST", { ids: [gone.id] });
  assert.equal(imported.data.skipped, 1);
  // Bob can still remove the pointer.
  assert.equal((await bob.call(`/api/library/entries/${gone.id}`, "DELETE")).status, 200);
  assert.deepEqual(await titles(bob), ["Kept"]);
});
