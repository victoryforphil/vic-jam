import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { accountStorage, forgetAccount, storedAccounts } from "./account-storage.ts";
import { desktopAccess, unsyncedDrawings } from "./cloud-access.ts";
import { BoardServiceError } from "./cloud.ts";
import { cloudSync } from "./cloud-sync.ts";
import { createDesktopSession } from "./desktop-session.ts";
import { LibraryError } from "./library-client.ts";
import { libraryController } from "./library-controller.ts";
import { applyBatch, createBoard, type Board } from "./model.ts";

const alice = "a".repeat(64), bob = "b".repeat(64);
const main = "https://jam.victoryfor.dev";

function disk() {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); },
  };
}

type Sent = { method: string; path: string; body?: string; token?: string };

/** The native side, with a stand-in for the paired browser. */
function native(t: TestContext, account = alice) {
  const fake = {
    status: "", account, codes: 0, sent: [] as Sent[], forgotten: [] as string[],
    answer: (_: Sent): object | Promise<object> => ({ status: 500, body: "" }),
  };
  const session = createDesktopSession({
    pollMs: 5, forget: name => { fake.forgotten.push(name); forgetAccount(name); },
    invoke: async <T>(command: string, args?: Record<string, unknown>) => {
      if (command === "sharing_status") return fake.status as T;
      if (command === "start_sharing") { fake.status = "waiting"; return `49152-${String(++fake.codes).padStart(12, "0")}` as T; }
      if (command === "stop_sharing") { fake.status = ""; return undefined as T; }
      if (!fake.status.startsWith("http")) throw new Error("Sharing disconnected. Sign in again.");
      const request = JSON.parse(args!.body as string) as Sent;
      if (request.path === "/api/desktop-session") return JSON.stringify({ status: 200, body: JSON.stringify({ account: fake.account }), type: "application/json" }) as T;
      fake.sent.push(request);
      return JSON.stringify(await fake.answer(request)) as T;
    },
  });
  t.after(() => session.signOut());
  async function connect(as = fake.account) {
    fake.account = as;
    await session.signIn();
    assert.match(session.state().code!, /^49152-/);
    fake.status = main;
    await until(() => session.state().phase === "connected");
  }
  return { fake, session, connect };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await wait(5);
  }
  assert.fail("Expected state was not reached");
}
const json = (body: object, status = 200) => ({ status, body: JSON.stringify(body), type: "application/json" });

test("signing in, losing the browser and signing out are distinct states", async t => {
  const { fake, session, connect } = native(t);
  await session.check();
  assert.equal(session.state().phase, "signed-out");
  await connect();
  assert.deepEqual(session.state(), { phase: "connected", origin: main, account: alice });
  assert.equal(fake.sent.length, 0, "connecting sends nothing but the account check");

  fake.status = "expired";
  await until(() => session.state().phase === "ended");
  assert.equal(session.state().account, alice, "a lost connection keeps whose work is on screen");
  assert.deepEqual(fake.forgotten, []);
  await connect();
  assert.deepEqual(fake.forgotten, []);

  await session.signOut();
  assert.deepEqual(session.state(), { phase: "signed-out" });
  assert.deepEqual(fake.forgotten, [alice]);
  assert.equal(fake.status, "");
});

test("a canceled or failed sign-in leaves nothing connected", async t => {
  const { fake, session } = native(t);
  await session.check();
  await session.signIn();
  assert.equal(session.state().phase, "waiting");
  await session.cancel();
  assert.deepEqual(session.state(), { phase: "signed-out", account: undefined, origin: undefined });
  assert.equal(fake.status, "");
  await session.signIn();
  fake.status = "expired";
  await until(() => session.state().phase === "ended");
  assert.equal(session.state().account, undefined);
  await assert.rejects(session.relay("{}"), /Not connected/);
});

test("access is bound to one account and stops when another signs in", async t => {
  const { fake, session, connect } = native(t);
  const storage = disk();
  await connect();
  const hers = desktopAccess(session, storage);
  const board = createBoard("Synthetic", crypto.randomUUID());
  hers.store.journal("k").write({ board: { ...board, revision: 1 }, baseRevision: 0 });
  hers.store.remember(board, "explicit");
  assert.deepEqual(unsyncedDrawings(alice, storage), { mine: 1, others: 0 });

  fake.status = "expired";
  await until(() => session.state().phase === "ended");
  await connect(bob);
  assert.deepEqual(fake.forgotten, [alice]);
  await assert.rejects(hers.boards.edit.read(board.id), (error: BoardServiceError) => error.status === 0);
  await assert.rejects(hers.library.list({ sort: "opened", query: "", offset: 0 }), (error: LibraryError) => error.kind === "signin");
  assert.equal(fake.sent.length, 0, "nothing of the first account reached the second one's browser");

  const his = desktopAccess(session, storage);
  assert.deepEqual([his.store.recoveries(), his.store.recents()], [[], []]);
  assert.deepEqual(unsyncedDrawings(bob, storage), { mine: 0, others: 1 });
  assert.deepEqual(hers.store.recents(), [], "titles went when the first account did");
  assert.equal(hers.store.recoveries().length, 1, "her unsynced edits are still on disk for her");
});

test("only unsynced edits reach the disk, under their account", () => {
  const storage = disk(), scoped = accountStorage(alice, storage);
  scoped.setItem("vic-jam:library-cache", "titles");
  scoped.setItem("vic-jam:web-recents", "titles");
  scoped.setItem("vic-jam:web-outbox:k", "edits");
  assert.deepEqual([...storage.data], [[`vic-jam:account:${alice}:vic-jam:web-outbox:k`, "edits"]]);
  assert.deepEqual(Array.from({ length: scoped.length }, (_, i) => scoped.key(i)).sort(), ["vic-jam:library-cache", "vic-jam:web-outbox:k", "vic-jam:web-recents"]);
  assert.deepEqual(storedAccounts(storage), [alice]);
  forgetAccount(alice);
  assert.equal(scoped.getItem("vic-jam:library-cache"), null);
  assert.equal(scoped.getItem("vic-jam:web-outbox:k"), "edits");
});

test("the gallery lists through the relay and empties when the connection ends", async t => {
  const { fake, session, connect } = native(t);
  await connect();
  const { library: service, storage, origin, proof } = desktopAccess(session, disk());
  const id = crypto.randomUUID();
  const entry = { id, title: "Synthetic map", openedAt: 1, editedAt: 1, revision: 2 };
  fake.answer = ({ path }) => json(path.endsWith("/refresh") ? { rows: [{ ...entry, state: "ok" }] } : { libraryId: "one", entries: [entry], total: 1, serverTime: 1 });
  const library = libraryController({ service, storage, origin, session: proof, browserRecents: () => [], clearBrowserRecents() {} });
  await library.load({ query: "two words & more" });
  assert.equal(library.state().rows[0].title, "Synthetic map");
  assert.deepEqual(fake.sent[0], { method: "GET", path: "/api/library?sort=opened&q=two+words+%26+more&offset=0" });

  // The network failing is not the session ending.
  fake.answer = () => ({ status: 0, body: "" });
  await library.load();
  assert.equal(library.state().phase, "offline");
  assert.equal(library.state().rows.length, 0, "the last search still filters the saved list");
  fake.status = "expired";
  await library.load();
  assert.deepEqual([library.state().phase, library.state().rows], ["signin", []]);
  assert.equal((await library.addLink(`tauri://localhost/b/${id}`)).ok, false);
});

test("a cloud drawing opens, saves through a lost connection and never sends twice", async t => {
  const { fake, session, connect } = native(t);
  await connect();
  const access = desktopAccess(session, disk());
  // Node has no navigator.onLine, so this computer counts as online.
  const online = () => session.connected(access.account);
  let saved: Board = createBoard("Synthetic", crypto.randomUUID());
  const requests: string[] = [];
  let loseReply = false;
  fake.answer = ({ method, path, body, token }) => {
    assert.equal(token, undefined);
    assert.equal(path, `/api/boards/${saved.id}/edit`);
    if (method === "PUT") {
      const { board, requestId } = JSON.parse(body!);
      if (!requests.includes(requestId)) { requests.push(requestId); saved = board; }
      if (loseReply) { fake.status = "expired"; throw new Error("closed"); }
    }
    return json({ board: saved });
  };
  const board = await access.boards.edit.read(saved.id);
  const outbox = access.store.journal("tab");
  const sync = cloudSync({ board, service: access.boards.edit, online, loadImage: async () => new Blob(), persist: entry => outbox.write(entry) });
  sync.start();
  t.after(sync.stop);
  const rename = (title: string) => {
    const { board } = sync.snapshot();
    sync.stage(applyBatch(board, { baseRevision: board.revision, edits: [{ type: "title", title }] }));
  };
  rename("First");
  await until(() => sync.snapshot().status === "Saved to cloud");
  assert.equal(saved.title, "First");

  loseReply = true;
  rename("Second");
  await until(() => sync.snapshot().status === "Offline");
  assert.equal(access.store.recoveries()[0].board.title, "Second");
  rename("Third");
  loseReply = false;
  await connect();
  await sync.retry();
  await until(() => sync.snapshot().status === "Saved to cloud");
  assert.equal(saved.title, "Third");
  assert.equal(requests.length, 3, "the save whose answer was lost was not applied twice");
  assert.deepEqual(access.store.recoveries(), []);
});

test("images come back as exact bytes, and links use the site's address", async t => {
  const { fake, session, connect } = native(t);
  await connect();
  const { boards, origin } = desktopAccess(session, disk());
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
  fake.answer = () => ({ status: 200, body: Buffer.from(bytes).toString("base64"), type: "image/png" });
  const blob = await boards.edit.readImage(crypto.randomUUID(), "c".repeat(64));
  assert.equal(blob.type, "image/png");
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
  assert.equal(origin, main);
});

test("presence keeps its beat while a large image is still loading", async t => {
  const { fake, session, connect } = native(t);
  await connect();
  const { edit } = desktopAccess(session, disk()).boards;
  const id = crypto.randomUUID();
  let finish = (_: object) => {};
  const slow = new Promise<object>(resolve => { finish = resolve; });
  fake.answer = ({ path }) => path.includes("/images/") ? slow : json({ people: [] });
  const image = edit.readImage(id, "c".repeat(64));
  for (let beat = 0; beat < 3; beat++) assert.deepEqual(await edit.presence(id, { beat }), { people: [] });
  assert.deepEqual(fake.sent.slice(1).map(({ method, path, body }) => [method, path, body]),
    [0, 1, 2].map(beat => ["POST", `/api/boards/${id}/presence`, JSON.stringify({ beat })]));
  finish({ status: 200, body: "AA==", type: "image/png" });
  assert.equal((await image).size, 1);

  fake.answer = () => ({ status: 204, body: "" });
  assert.equal(await edit.presence(id, {}), undefined);
  fake.answer = () => json({ error: "Not here" }, 404);
  await assert.rejects(edit.presence(id, {}), (error: BoardServiceError) => error.status === 404 && error.message === "Not here");
  const stop = new AbortController();
  fake.answer = () => new Promise(() => {});
  const waiting = edit.presence(id, {}, stop.signal);
  stop.abort();
  await assert.rejects(waiting, (error: BoardServiceError) => error.status === 0);
  assert.equal(session.state().phase, "connected");
});
