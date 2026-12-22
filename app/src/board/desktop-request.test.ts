import assert from "node:assert/strict";
import test from "node:test";
import { desktopRequest } from "./desktop-request.ts";
import { boardService, newOwnerToken } from "./cloud.ts";
import { createBoard } from "./model.ts";

test("a desktop session cannot forward arbitrary URLs, methods or headers", async t => {
  const calls = t.mock.method(globalThis, "fetch", () => Response.json({}));
  const request = { method: "GET", path: "/api/boards/example", token: newOwnerToken() };
  for (const path of ["//example.org", "https://example.org", "/api/boards/../admin", "/api/boards/a%2fb", "/api/boards/a?x", "/api/boards/a/viewer/extra"]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, path })));
  }
  for (const change of [{ method: "DELETE" }, { method: "PATCH" }, { token: "bad\r\nCookie: bad" }]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, ...change })));
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("the paired browser accepts only an image PUT and forwards exact binary bytes", async t => {
  const token = newOwnerToken();
  const hash = "a".repeat(64);
  const path = `/api/boards/example/images/${hash}`;
  const bytes = Uint8Array.from({ length: 8193 }, (_, i) => i % 256);
  const calls = t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    assert.equal(url, path);
    assert.equal(init.method, "PUT");
    assert.equal(new Headers(init.headers).get("Content-Type"), "image/png");
    assert.equal(new Headers(init.headers).get("Authorization"), `Bearer ${token}`);
    assert.deepEqual(init.body, bytes);
    return Response.json({}, { status: 201 });
  });
  for (const change of [{ method: "GET" }, { method: "POST" }, { path: path + "/extra" }, { path: path.slice(0, -1) }]) {
    await assert.rejects(desktopRequest(JSON.stringify({ method: "PUT", token, path, body: "AA==", ...change })));
  }
  assert.equal(calls.mock.callCount(), 0);
  const service = boardService("http://127.0.0.1:8757", async message => {
    const reply = JSON.parse(await desktopRequest(message));
    return new Response(reply.body, { status: reply.status });
  });
  assert.equal((await service.uploadImage("example", token, hash, new Blob([bytes]))).status, 201);
  assert.equal(calls.mock.callCount(), 1);
});

test("Notion desktop relay uses the paired browser session without forwarding credentials", async t => {
  const body = JSON.stringify({ mode: "title", ref: "fixture" });
  const request = { method: "POST", path: "/api/notion/read", body };
  const calls = t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    assert.equal(path, request.path);
    assert.equal(init.body, body);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    return Response.json({ error: "connect" }, { status: 401 });
  });
  for (const path of ["/api/notion/read?payload=1", "/api/notion/callback", "/api/notion/disconnect", "https://api.notion.com/v1/pages/a"]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, path })));
  }
  const result = JSON.parse(await desktopRequest(JSON.stringify(request)));
  assert.equal(result.status, 401);
  assert.deepEqual(JSON.parse(result.body), { error: "connect" });
  assert.equal(calls.mock.callCount(), 1);
});

test("desktop publishes only to the browser's own board endpoint and fails closed on login HTML", async t => {
  const board = createBoard("Synthetic");
  const token = newOwnerToken();
  const calls = t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    assert.equal(path, "/api/boards/" + board.id);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "same-origin");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer " + token);
    return Response.json({ board });
  });
  const service = boardService("https://jam.victoryfor.dev", async message => {
    const response = JSON.parse(await desktopRequest(message));
    return new Response(response.body, { status: response.status });
  });
  assert.deepEqual(await service.create(board, token), board);
  calls.mock.mockImplementation(() => new Response("Sign in", { headers: { "Content-Type": "text/html" } }));
  await assert.rejects(service.read(board.id, token), /unreachable/);
});
