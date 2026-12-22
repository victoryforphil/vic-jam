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
