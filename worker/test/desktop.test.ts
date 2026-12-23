import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { accountHeader, accountPattern } from "../../app/src/board/account.ts";
import { desktopAccess } from "../../app/src/board/cloud-access.ts";
import { boardService, newOwnerToken } from "../../app/src/board/cloud.ts";
import { cloudSync } from "../../app/src/board/cloud-sync.ts";
import { desktopRequest, verifyDesktopSession } from "../../app/src/board/desktop-request.ts";
import { createDesktopSession } from "../../app/src/board/desktop-session.ts";
import { imageId } from "../../app/src/board/image-data.ts";
import { applyBatch, createBoard, type Board } from "../../app/src/board/model.ts";
import { sharing } from "../../app/src/board/sharing.ts";
import { startWebRuntime } from "./web-runtime.ts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; }, clear: () => data.clear(), key: i => [...data.keys()][i] ?? null,
    setItem: (key, value) => { data.set(key, value); }, removeItem: key => { data.delete(key); },
    getItem: key => data.get(key) ?? null,
  };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await wait(10);
  }
  assert.fail("Expected state was not reached");
}

// The desktop app, the paired browser page and the Worker, joined as in production. Only the loopback socket between
// the first two is replaced by a call; its own tests are in app/src-tauri/src/sharing.rs.
test("a paired desktop edits the account's own cloud drawings, and only as that account", { timeout: 45_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const people = { alice: await runtime.assertion("alice-synthetic"), bob: await runtime.assertion("bob-synthetic") };
  const real = globalThis.fetch;
  // The browser: its Access session, and nothing the desktop can see.
  let person: keyof typeof people | undefined = "alice";
  const site = (path: string, init: RequestInit = {}, as = person) => {
    const headers = new Headers(init.headers);
    if (as) headers.set("Cf-Access-Jwt-Assertion", people[as]);
    if (init.method && init.method !== "GET") headers.set("Origin", runtime.url);
    return real(runtime.url + path, { ...init, headers });
  };
  t.mock.method(globalThis, "fetch", (input: string, init?: RequestInit) => input.startsWith("/") ? site(input, init) : real(input, init));

  let page: { life: AbortController; account?: string } | undefined, waiting = false;
  async function pair() {
    const life = new AbortController();
    page = { life, account: await verifyDesktopSession(life.signal) };
    waiting = false;
  }
  const session = createDesktopSession({ pollMs: 10, forget() {}, invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === "start_sharing") { waiting = true; return "49152-000000000000" as T; }
    if (command === "stop_sharing") { page?.life.abort(); page = undefined; waiting = false; return undefined as T; }
    if (command === "sharing_status") return (waiting ? "waiting" : page ? "https://jam.victoryfor.dev" : "expired") as T;
    if (!page) throw new Error("Sharing disconnected.");
    try { return await desktopRequest(args!.body as string, page.life.signal, page.account) as T; } catch (error) {
      page = undefined;
      throw error;
    }
  } });
  t.after(() => session.signOut());
  async function connect() {
    await session.signIn();
    await pair();
    await until(() => session.state().phase === "connected");
  }

  // A drawing with a picture that already exists on the web.
  const id = crypto.randomUUID(), edit = `/api/boards/${id}/edit`;
  const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")]);
  const asset = await imageId(await png.arrayBuffer());
  const web = (method: string, path: string, body: object, as?: "alice" | "bob") => site(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, as);
  const blank = createBoard("Made on the web", id);
  assert.equal((await web("POST", edit, { board: blank })).status, 201);
  assert.equal((await site(`${edit}/images/${asset}`, { method: "PUT", headers: { "Content-Type": "image/png" }, body: png })).status, 201);
  const drawn = applyBatch(blank, { baseRevision: 0, edits: [{ type: "create", node: { id: "n", type: "image", assetId: asset, label: "Synthetic", x: 0, y: 0, width: 10, height: 10 } }] });
  assert.equal((await web("PUT", edit, { board: drawn, baseRevision: 0, requestId: crypto.randomUUID() })).status, 200);
  await web("POST", "/api/library/entries", { id });

  await connect();
  assert.match(session.state().account!, accountPattern);
  const storage = memoryStorage(), access = desktopAccess(session, storage);
  const listed = await access.library.list({ sort: "opened", query: "made on", offset: 0 });
  assert.deepEqual(listed.entries.map(entry => entry.id), [id]);
  const opened = await access.boards.edit.read(id);
  assert.deepEqual(opened, drawn);
  assert.deepEqual(await (await access.boards.edit.readImage(id, asset)).arrayBuffer(), await png.arrayBuffer());

  // Autosave, seen from the web.
  const onWeb = async () => (await (await site(edit, {}, "alice")).json()).board as Board;
  const outbox = access.store.journal("tab");
  const sync = cloudSync({ board: opened, service: access.boards.edit, online: () => session.connected(access.account),
    loadImage: async () => png, persist: entry => outbox.write(entry) });
  sync.start();
  t.after(sync.stop);
  const stage = (title: string) => {
    const { board } = sync.snapshot();
    sync.stage(applyBatch(board, { baseRevision: board.revision, edits: [{ type: "title", title }] }));
  };
  stage("Edited on the desktop");
  await until(() => sync.snapshot().status === "Saved to cloud");
  assert.equal((await onWeb()).title, "Edited on the desktop");
  const renamed = await access.library.rename(id, "Renamed on the desktop", sync.snapshot().board.revision, crypto.randomUUID());
  assert.equal((await onWeb()).title, renamed.title);

  // Each side sees the other as another window of the same person, and learns which revision is saved.
  const beat = (kind: "web" | "desktop") => ({ client: crypto.randomUUID(), kind, name: "Bodie", visible: true, editing: false, cursor: null, trail: [] });
  assert.equal((await web("POST", `/api/boards/${id}/presence`, beat("web"))).status, 200);
  const here = await access.boards.edit.presence(id, beat("desktop"));
  assert.deepEqual([here.revision, here.peers.map(({ kind, mine }) => [kind, mine])], [renamed.revision, [["web", true]]]);
  const there = await (await web("POST", `/api/boards/${id}/presence`, beat("web"))).json();
  assert.ok(there.peers.some((peer: { kind: string; mine: boolean }) => peer.kind === "desktop" && peer.mine));

  // A comment from the desktop reaches the web, and the answer comes back.
  const thread = crypto.randomUUID(), say = { thread, name: "Bodie" };
  await access.boards.edit.comments(id, { op: "start", since: 0, ...say, id: crypto.randomUUID(), body: "From the desktop", at: { x: 0, y: 0 } });
  assert.equal((await web("POST", `/api/boards/${id}/comments`, { op: "reply", since: 0, ...say, id: crypto.randomUUID(), body: "From the web" })).status, 200);
  assert.equal((await access.boards.edit.presence(id, beat("desktop"))).comments, 2);
  const talk = await access.boards.edit.comments(id, { op: "read", since: 1 });
  assert.deepEqual(talk.comments.map(({ body, mine }) => [body, mine]), [["From the web", true]]);

  // The rename moved the drawing on, so this edit conflicts and stays recoverable.
  stage("Conflicting edit");
  await until(() => sync.snapshot().status === "Conflict");
  assert.equal((await onWeb()).title, "Renamed on the desktop");
  assert.equal(access.store.recoveries()[0].board.title, "Conflicting edit");

  // The browser changes accounts without telling the desktop. The write is refused before it runs, as either person.
  const before = await onWeb();
  person = "bob";
  const forged = applyBatch(before, { baseRevision: before.revision, edits: [{ type: "title", title: "Written as someone else" }] });
  await assert.rejects(access.boards.edit.save(forged, before.revision, crypto.randomUUID()));
  assert.deepEqual(await onWeb(), before);
  assert.equal(session.state().phase, "ended");
  await connect();
  assert.notEqual(session.state().account, access.account);
  const theirs = desktopAccess(session, storage);
  assert.deepEqual((await theirs.library.list({ sort: "opened", query: "", offset: 0 })).entries, []);
  assert.deepEqual(theirs.store.recoveries(), []);
  await assert.rejects(access.boards.edit.read(id));

  // Review links still work over the same connection: publish, read, update, revoke, denied.
  person = "alice";
  await session.signOut();
  await connect();
  const draft = applyBatch(createBoard("Local draft"), { baseRevision: 0, edits: [{ type: "title", title: "Local draft v1" }] });
  const review = sharing(draft.id, boardService("https://jam.victoryfor.dev", session.relay), memoryStorage());
  assert.equal(await review.active(), null);
  const first = await review.publish(draft, null);
  const viewer = first.url.split(".").at(-1)!;
  const view = () => site(`/api/boards/${draft.id}/viewer`, { headers: { Authorization: `Bearer ${viewer}` } }, "bob");
  assert.equal((await (await view()).json()).board.title, "Local draft v1");
  const second = applyBatch(draft, { baseRevision: draft.revision, edits: [{ type: "title", title: "Local draft v2" }] });
  assert.equal((await review.publish(second, first)).url, first.url);
  assert.equal((await (await view()).json()).board.title, "Local draft v2");
  await review.revoke();
  assert.equal((await view()).status, 403);
  assert.equal((await access.library.list({ sort: "opened", query: "", offset: 0 })).total, 1, "publishing a draft adds nothing to My documents");

  // Signed out of the site: the next request ends the desktop session and changes nothing.
  person = undefined;
  await assert.rejects(access.boards.edit.read(id));
  assert.equal(session.state().phase, "ended");
});

test("a request pinned to an account is refused on every API route once the browser is someone else", async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const [alice, bob] = await Promise.all([runtime.assertion("alice-synthetic"), runtime.assertion("bob-synthetic")]);
  const get = (path: string, auth?: string, pinned?: string, init: RequestInit = {}) => fetch(runtime.url + path, { ...init, headers: {
    ...init.headers, ...(auth && { "Cf-Access-Jwt-Assertion": auth }), ...(pinned !== undefined && { [accountHeader]: pinned }) } });
  const account = (await get("/api/desktop-session", alice)).headers.get(accountHeader)!;
  assert.match(account, accountPattern);
  assert.notEqual((await get("/api/desktop-session", bob)).headers.get(accountHeader), account);
  const anonymous = await get("/api/desktop-session");
  assert.deepEqual([anonymous.status, anonymous.headers.get(accountHeader)], [403, null]);
  assert.equal((await get("/api/library", alice, account)).status, 200);
  assert.equal((await get("/api/library", alice)).status, 200, "a browser sends no pin");
  const board = `/api/boards/${crypto.randomUUID()}`;
  for (const [auth, pin] of [[bob, account], [undefined, account], [alice, ""], [alice, "f".repeat(64)]] as const) {
    for (const path of ["/api/library", board + "/edit", board + "/presence", "/api/desktop-session"]) assert.equal((await get(path, auth, pin)).status, 401, path);
    assert.equal((await get("/api/notion/session", auth, pin, { method: "POST" })).status, 401);
    assert.equal((await get(board, auth, pin, { headers: { Authorization: `Bearer ${newOwnerToken()}` } })).status, 401);
  }
});
