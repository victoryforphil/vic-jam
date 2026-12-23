import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { cloudSync } from "../../app/src/board/cloud-sync.ts";
import { imageId } from "../../app/src/board/image-data.ts";
import { createBoard, applyBatch, type Board } from "../../app/src/board/model.ts";
import { boardPath, webBoardRoute } from "../../app/src/board/web-board-path.ts";
import { webBoardStore } from "../../app/src/board/web-board-store.ts";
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
  for (let i = 0; i < 250; i++) {
    if (check()) return;
    await wait(20);
  }
  assert.fail("Expected sync state was not reached");
}

test("cloud board URLs: two verified identities, durable autosave and private grant isolation", { timeout: 45_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const [alice, bob, wrongAudience] = await Promise.all([
    runtime.assertion("alice-synthetic"), runtime.assertion("bob-synthetic"), runtime.assertion("alice-synthetic", "wrong"),
  ]);
  const request = (path: string, method: string, auth?: string, body?: object, more: Record<string, string> = {}) => {
    const headers = new Headers(more);
    if (auth) headers.set("Cf-Access-Jwt-Assertion", auth);
    if (body) headers.set("Content-Type", body instanceof Blob ? "image/png" : "application/json");
    return fetch(runtime.url + path, { method, headers, body: body instanceof Blob ? body : JSON.stringify(body) });
  };
  const room = (id: string) => `/api/boards/${id}`;
  const edit = (id: string) => `${room(id)}/edit`;
  async function document(response: Response): Promise<Board> {
    const data = await response.json();
    if (!response.ok) throw new BoardServiceError(response.status, data.error);
    return data.board;
  }
  function client(auth: string) {
    return {
      presence: async () => undefined,
      create: (id: string, title: string) => request(edit(id), "POST", auth, { board: createBoard(title, id) }).then(document),
      read: (id: string) => request(edit(id), "GET", auth).then(document),
      save: (board: Board, baseRevision: number, requestId: string) =>
        request(edit(board.id), "PUT", auth, { board, baseRevision, requestId }).then(document),
      async readImage(id: string, asset: string) {
        const response = await request(`${edit(id)}/images/${asset}`, "GET", auth);
        if (!response.ok) throw new BoardServiceError(response.status, "Missing image");
        return response.blob();
      },
      async uploadImage(id: string, asset: string, blob: Blob) {
        const response = await request(`${edit(id)}/images/${asset}`, "PUT", auth, blob);
        if (!response.ok) throw new BoardServiceError(response.status, "Upload failed");
        return response;
      },
    };
  }
  const clientA = client(alice), clientB = client(bob);
  const board = createBoard("Santa Cruz Heron"), { id } = board;
  const firstEdit = applyBatch(board, { baseRevision: 0, edits: [{ type: "title", title: "Synthetic request routing" }] });
  const path = edit(id);
  const status = (code: number) => (error: unknown) => error instanceof BoardServiceError && error.status === code;
  assert.equal((await request(path, "POST", undefined, { board }, { "Cf-Access-Authenticated-User-Email": "alice@example.invalid" })).status, 403);
  assert.equal((await request(path, "GET", wrongAudience)).status, 403);
  assert.equal((await request(path, "POST", alice, { board: firstEdit })).status, 400);
  await assert.rejects(clientB.read(id), status(404));

  const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")]);
  const assetId = await imageId(await png.arrayBuffer());
  const store = webBoardStore(memoryStorage());
  const key = crypto.randomUUID();
  const firstJournal = store.journal(key);
  firstJournal.write({ board, baseRevision: null, createTitle: board.title });
  store.remember(board, "resume");
  assert.equal(store.last(), id);
  assert.deepEqual(webBoardRoute(boardPath(id), ""), { kind: "cloud", id });
  assert.deepEqual(webBoardRoute(boardPath(id), "#view=anything"), { kind: "review" });

  let online = true;
  const recovery = { loadImage: async (asset: string) => { assert.equal(asset, assetId); return png; }, online: () => online };
  const reservations: string[] = [];
  const reserve: typeof clientA.create = (id, title) => {
    reservations.push(title);
    return clientA.create(id, title);
  };
  const lostCreate = cloudSync({ ...recovery, board, journal: firstJournal.read(id), persist: firstJournal.write,
    service: { ...clientA, async create(id, title) {
      await reserve(id, title);
      throw new BoardServiceError(0, "Dropped create response");
    } },
  });
  t.after(lostCreate.stop);
  lostCreate.start();
  lostCreate.stage(firstEdit);
  await until(() => lostCreate.snapshot().status === "Sync error");
  assert.deepEqual(await clientB.read(id), board);
  await assert.rejects(clientB.create(id, board.title), status(403));
  lostCreate.stop();

  const next = applyBatch(firstEdit, { baseRevision: 1, edits: [
    { type: "create", node: { id: "routing", type: "section", label: "Routing", x: 0, y: 0, width: 300, height: 300, notes: "# Synthetic notes\n\nKeep the image." } },
    { type: "create", node: { id: "picture", type: "image", label: "PNG fixture", parentId: "routing", x: 20, y: 40, width: 60, height: 60, assetId } },
  ] });
  const journal = store.journal(key);
  let began: () => void = () => {}, release: () => void = () => {};
  const inFlight = new Promise<void>(resolve => { began = resolve; });
  const dropResponse = new Promise<void>(resolve => { release = resolve; });
  assert.deepEqual(journal.read(id)?.board, firstEdit);
  const lostSave = cloudSync({ ...recovery, board: firstEdit, journal: journal.read(id), persist: journal.write,
    service: { ...clientA, create: reserve, async save(board, base, requestId) {
      await clientA.save(board, base, requestId);
      began();
      await dropResponse;
      throw new BoardServiceError(0, "Dropped save response");
    } },
  });
  t.after(lostSave.stop);
  lostSave.start();
  await inFlight;
  assert.deepEqual(reservations, ["Santa Cruz Heron", "Santa Cruz Heron"]);
  assert.equal(lostSave.snapshot().status, "Saving…");
  lostSave.stage(next);
  const savedAttempt = journal.read(id)?.attempt;
  assert.deepEqual(savedAttempt?.board, firstEdit);
  release();
  await until(() => lostSave.snapshot().status === "Sync error");
  lostSave.stop();

  const reopened = store.journal(key);
  assert.deepEqual(reopened.read(id)?.board, next);
  online = false;
  const sent: string[] = [];
  const synced = cloudSync({ ...recovery, board: next, journal: reopened.read(id), persist: reopened.write,
    service: { ...clientA, save(board, base, requestId) { sent.push(requestId); return clientA.save(board, base, requestId); } },
  });
  t.after(synced.stop);
  synced.start();
  await until(() => synced.snapshot().status === "Offline");
  assert.equal((await clientB.read(id)).revision, 1);
  online = true;
  await synced.retry();
  await until(() => synced.snapshot().status === "Saved to cloud");
  assert.equal(sent[0], savedAttempt?.requestId);
  assert.equal(sent.length, 2);
  assert.equal(reopened.read(id), undefined);
  assert.deepEqual(await clientB.read(id), next);
  assert.deepEqual(await (await clientB.readImage(id, assetId)).arrayBuffer(), await png.arrayBuffer());

  const winner = { ...next, revision: next.revision + 1, title: "Edited by device B" };
  await clientB.save(winner, next.revision, crypto.randomUUID());
  const stale = { ...next, revision: winner.revision, title: "Keep device A draft" };
  synced.stage(stale);
  await synced.retry();
  assert.equal(synced.snapshot().status, "Conflict");
  assert.deepEqual(await clientA.read(id), winner);
  assert.deepEqual(await clientA.create(id, board.title), winner); // Late blank-create retry does not reset anyone’s edits.
  assert.deepEqual(store.recoveries().map(row => row.board), [stale]);
  assert.equal(store.journal(key).read(id)?.conflict, true);
  assert.equal((await request(path, "GET")).status, 403);
  assert.equal((await request(path, "PUT", undefined, { board: stale })).status, 403);
  assert.equal((await request(`${path}/images/${assetId}`, "GET")).status, 403);
  assert.equal((await request(`${path}/images/${assetId}`, "PUT", undefined, png)).status, 403);
  assert.equal((await request(path, "GET", bob, undefined, { Origin: "http://localhost:1420" })).status, 403);

  const owner = { Authorization: `Bearer ${newOwnerToken()}` };
  const viewerToken = newOwnerToken(), viewer = { Authorization: `Bearer ${viewerToken}` };
  const privateBoard = createBoard(), privatePath = room(privateBoard.id);
  assert.equal((await request(privatePath, "POST", alice, { board: privateBoard }, owner)).status, 201);
  await assert.rejects(clientA.create(privateBoard.id, privateBoard.title), status(403));
  await assert.rejects(clientB.read(privateBoard.id), status(403));
  assert.equal((await request(`${edit(privateBoard.id)}/images/${assetId}`, "PUT", bob, png)).status, 403);
  assert.equal((await request(room(id), "GET", alice, undefined, owner)).status, 403);
  assert.equal((await request(privatePath + "/viewer", "PUT", alice, { viewerToken }, owner)).status, 200);
  assert.deepEqual(await document(await request(privatePath + "/viewer", "GET", bob, undefined, viewer)), privateBoard);
  assert.equal((await request(privatePath, "PUT", bob, { board: { ...privateBoard, revision: 1 }, baseRevision: 0, requestId: "reviewer" }, viewer)).status, 403);
  assert.equal((await request(privatePath + "/viewer", "DELETE", alice, undefined, owner)).status, 200);
  assert.equal((await request(privatePath + "/viewer", "GET", bob, undefined, viewer)).status, 403);
  assert.deepEqual(await document(await request(privatePath, "GET", alice, undefined, owner)), privateBoard);

  assert.equal((await request("/mcp", "POST", bob, {}, { "X-Vic-Jam-Board-ID": id })).status, 401);
  assert.equal((await request("/mcp", "POST", bob, {}, { ...owner, "X-Vic-Jam-Board-ID": id })).status, 403);
  const batch = { reviewToken: viewerToken, actor: "Synthetic agent", baseRevision: winner.revision,
    requestId: "link-denied", preview: false, edits: [{ type: "title", title: "Denied" }] };
  assert.equal((await request(`${room(id)}/agent`, "POST", bob, batch, owner)).status, 403);
});
