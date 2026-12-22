import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { start } from "./runtime.ts";
import { boardService, BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { applyBatch, createBoard } from "../../app/src/board/model.ts";


function status(code: number) {
  return (error: unknown) => error instanceof BoardServiceError && error.status === code;
}

test("local Worker and SQLite Durable Objects", { timeout: 60_000 }, async t => {
  await mkdir(".wrangler", { recursive: true });
  const dir = await mkdtemp(resolve(".wrangler", "test-"));
  const owner = newOwnerToken();
  const stranger = newOwnerToken();
  const original = createBoard("Request flow");
  const next = applyBatch(original, { baseRevision: 0, edits: [
    { type: "create", node: { id: "gateway", type: "box", x: 0, y: 0, width: 120, height: 80, label: "Gateway" } },
  ] });
  let server = await start(dir, false);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });

  await t.test("creation defaults to denied without Access", async () => {
    await assert.rejects(server.client.create(original, owner), status(403));
    await server.stop();
    server = await start(dir);
  });

  const { url, client } = server;
  const endpoint = url + "/api/boards/" + original.id;
  const headers = { Authorization: "Bearer " + owner, "Content-Type": "application/json" };

  await t.test("serves the app and keeps API requests out of the SPA fallback", async () => {
    assert.match(await (await fetch(url)).text(), /<script[^>]*src=/);
    assert.equal((await fetch(url + "/api/missing")).status, 404);
    assert.equal((await fetch(endpoint)).status, 401);
  });

  await t.test("allows local web and native origins, rejects other origins and insecure endpoints", async () => {
    for (const origin of ["http://127.0.0.1:1420", "tauri://localhost", "http://tauri.localhost"]) {
      const preflight = await fetch(endpoint, { method: "OPTIONS", headers: { Origin: origin } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    }
    const denied = await fetch(endpoint, { headers: { ...headers, Origin: "https://example.org" } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
    assert.throws(() => boardService("http://example.org"), /HTTPS/);
  });

  await t.test("isolates boards and rejects the wrong grant on every operation", async () => {
    assert.deepEqual(await client.create(original, owner), original);
    assert.deepEqual(await client.create(original, owner), original);
    await assert.rejects(client.create(original, stranger), status(403));
    await assert.rejects(client.read(original.id, stranger), status(403));
    await assert.rejects(client.save(next, stranger, 0, "denied"), status(403));
    const other = createBoard("Unrelated");
    await client.create(other, stranger);
    await assert.rejects(client.read(other.id, owner), status(403));
    const read = await fetch(endpoint, { headers });
    assert.equal(read.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await read.json(), { board: original });
  });

  await t.test("invalid, oversized and mismatched payloads preserve the saved revision", async () => {
    for (const board of [{ ...next, id: "wrong" }, { ...next, formatVersion: 55 }, { ...next, edges: [{}] }]) {
      const body = JSON.stringify({ board, baseRevision: 0, requestId: "bad" });
      assert.equal((await fetch(endpoint, { method: "PUT", headers, body })).status, 400);
    }
    await assert.rejects(client.save({ ...next, title: "x".repeat(1024 * 1024) }, owner, 0, "large"), status(413));
    assert.deepEqual(await client.read(original.id, owner), original);
  });

  await t.test("deduplicates retries and rejects reused IDs, stale revisions and rollback", async () => {
    assert.deepEqual(await client.save(next, owner, 0, "save-1"), next);
    assert.deepEqual(await client.save(next, owner, 0, "save-1"), next);
    await assert.rejects(client.save({ ...next, title: "overwrite" }, owner, 0, "save-1"), status(409));
    await assert.rejects(client.save(next, owner, 0, "late"), status(409));
    await assert.rejects(client.save(original, owner, 1, "rollback"), status(409));
    assert.deepEqual(await client.read(original.id, owner), next);
  });

  await t.test("a second client reopens after restart and can safely retry a lost acknowledgement", async () => {
    await server.stop();
    await assert.rejects(client.save(next, owner, 0, "save-1"), status(0));
    server = await start(dir);
    assert.deepEqual(await server.client.read(original.id, owner), next);
    assert.deepEqual(await server.client.save(next, owner, 0, "save-1"), next);
    await assert.rejects(server.client.read(original.id, stranger), status(403));
  });

  await t.test("only one concurrent writer advances a given base revision", async () => {
    const outcomes = await Promise.allSettled(["A", "B"].map(title =>
      server.client.save({ ...next, title, revision: 2 }, owner, 1, title)));
    const winner = outcomes.find(result => result.status === "fulfilled");
    const loser = outcomes.find(result => result.status === "rejected");
    assert.ok(winner && loser && status(409)(loser.reason));
    assert.deepEqual(await server.client.save(next, owner, 0, "save-1"), next);
    assert.deepEqual(await server.client.read(original.id, owner), winner.value);
  });
});
