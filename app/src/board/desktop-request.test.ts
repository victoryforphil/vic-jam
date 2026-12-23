import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { accountHeader } from "./account.ts";
import { desktopRequest } from "./desktop-request.ts";
import { boardService, newOwnerToken } from "./cloud.ts";
import { createBoard } from "./model.ts";

const activeSession = new AbortController().signal;

function mockRelay(t: TestContext, forward: (path: string, init: RequestInit) => Response) {
  let authorized = true;
  const calls = t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    if (path !== "/api/desktop-session") return forward(path, init);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(init.body, undefined);
    assert.equal(init.headers, undefined);
    return new Response(null, { status: authorized ? 204 : 403 });
  });
  return { calls, expire: () => { authorized = false; } };
}

test("a desktop session cannot forward arbitrary URLs, methods or headers", async t => {
  const calls = t.mock.method(globalThis, "fetch", () => Response.json({}));
  const request = { method: "GET", path: "/api/boards/example", token: newOwnerToken() };
  for (const path of ["//example.org", "https://example.org", "/api/boards/../admin", "/api/boards/a%2fb", "/api/boards/a?x", "/api/boards/a/viewer/extra"]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, path }), activeSession));
  }
  for (const change of [{ method: "DELETE" }, { method: "PATCH" }, { token: "bad\r\nCookie: bad" }]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, ...change }), activeSession));
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("the paired browser accepts only an image PUT and forwards exact binary bytes", async t => {
  const token = newOwnerToken();
  const hash = "a".repeat(64);
  const path = `/api/boards/example/images/${hash}`;
  const bytes = Uint8Array.from({ length: 8193 }, (_, i) => i % 256);
  const { calls } = mockRelay(t, (url, init) => {
    assert.equal(url, path);
    assert.equal(init.method, "PUT");
    assert.equal(new Headers(init.headers).get("Content-Type"), "image/png");
    assert.equal(new Headers(init.headers).get("Authorization"), `Bearer ${token}`);
    assert.deepEqual(init.body, bytes);
    return Response.json({}, { status: 201 });
  });
  for (const change of [{ method: "GET" }, { method: "POST" }, { path: path + "/extra" }, { path: path.slice(0, -1) }]) {
    await assert.rejects(desktopRequest(JSON.stringify({ method: "PUT", token, path, body: "AA==", ...change }), activeSession));
  }
  assert.equal(calls.mock.callCount(), 0);
  const service = boardService("http://127.0.0.1:8757", async message => {
    const reply = JSON.parse(await desktopRequest(message, activeSession));
    return new Response(reply.body, { status: reply.status });
  });
  assert.equal((await service.uploadImage("example", token, hash, new Blob([bytes]))).status, 201);
  assert.equal(calls.mock.callCount(), 2);
});

test("Notion desktop relay uses the paired browser session without forwarding credentials", async t => {
  const body = JSON.stringify({ mode: "title", ref: "fixture" });
  const request = { method: "POST", path: "/api/notion/read", body };
  const { calls } = mockRelay(t, (path, init) => {
    assert.equal(path, request.path);
    assert.equal(init.body, body);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.cache, "no-store");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    return Response.json({ error: "connect" }, { status: 401 });
  });
  for (const path of ["/api/notion/read?payload=1", "/api/notion/callback", "/api/notion/disconnect", "https://api.notion.com/v1/pages/a"]) {
    await assert.rejects(desktopRequest(JSON.stringify({ ...request, path }), activeSession));
  }
  const result = JSON.parse(await desktopRequest(JSON.stringify(request), activeSession));
  assert.equal(result.status, 401);
  assert.deepEqual(JSON.parse(result.body), { error: "connect" });
  assert.equal(calls.mock.callCount(), 2);
});

test("desktop publishes only to the browser's own board endpoint and stops after Access expires", async t => {
  const board = createBoard("Synthetic");
  const token = newOwnerToken();
  const { calls, expire } = mockRelay(t, (path, init) => {
    assert.equal(path, "/api/boards/" + board.id);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "same-origin");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer " + token);
    return Response.json({ board });
  });
  const service = boardService("https://jam.victoryfor.dev", async message => {
    const response = JSON.parse(await desktopRequest(message, activeSession));
    return new Response(response.body, { status: response.status });
  });
  assert.deepEqual(await service.create(board, token), board);
  expire();
  await assert.rejects(service.revokeViewer(board.id, token), /Keep your local copy/);
  assert.deepEqual(calls.mock.calls.map(call => call.arguments[0]), [
    "/api/desktop-session", "/api/boards/" + board.id, "/api/desktop-session",
  ]);
  calls.mock.mockImplementation((path: string) => path === "/api/desktop-session"
    ? new Response(null, { status: 204 })
    : new Response("Sign in", { headers: { "Content-Type": "text/html" } }));
  await assert.rejects(service.read(board.id, token), /unreachable/);
});

test("sign-out during Access verification does not send the queued publication", async t => {
  const controller = new AbortController();
  const board = createBoard("Unpublished draft");
  const calls = t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    assert.equal(path, "/api/desktop-session");
    controller.abort();
    assert.equal(init.signal?.aborted, true);
    return new Response(null, { status: 204 });
  });
  await assert.rejects(desktopRequest(JSON.stringify({
    method: "POST", path: "/api/boards/" + board.id, token: newOwnerToken(), body: JSON.stringify({ board }),
  }), controller.signal), { name: "AbortError" });
  assert.equal(calls.mock.callCount(), 1);
});

test("an active relay fetch shares the desktop session's cancellation signal", async t => {
  const controller = new AbortController();
  const path = "/api/boards/example";
  const calls = t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    if (url === "/api/desktop-session") return new Response(null, { status: 204 });
    assert.equal(url, path);
    const signal = init.signal!;
    assert.equal(signal.aborted, false);
    const pending = new Promise<Response>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    controller.abort();
    return pending;
  });
  await assert.rejects(desktopRequest(JSON.stringify({ method: "GET", path, token: newOwnerToken() }),
    controller.signal), { name: "AbortError" });
  assert.equal(calls.mock.callCount(), 2);
});

const account = "a".repeat(64);
const id = "00000000-0000-4000-8000-000000000001";
const asset = "b".repeat(64);
const ask = (request: object, as: string | undefined = account) => desktopRequest(JSON.stringify(request), activeSession, as);

test("My documents allows exactly the routes it needs", async t => {
  const board = `/api/boards/${id}`, entry = `/api/library/entries/${id}`, list = "/api/library?sort=opened&q=&offset=0";
  const { calls } = mockRelay(t, () => Response.json({}));
  const allowed = [
    ["GET", board + "/edit"], ["POST", board + "/edit", "{}"], ["PUT", board + "/edit", "{}"], ["POST", board + "/presence", "{}"], ["POST", board + "/comments", "{}"],
    ["GET", board + "/mcp-access"], ["POST", board + "/mcp-access", '{"scope":"edit"}'],
    ["GET", `${board}/edit/images/${asset}`], ["PUT", `${board}/edit/images/${asset}`, "AA=="],
    ["GET", list], ["GET", "/api/library?sort=title&q=two+words+%26&offset=50"],
    ["POST", "/api/library/entries", "{}"], ["POST", "/api/library/refresh", "{}"],
    ["DELETE", entry], ["POST", entry + "/restore", "{}"], ["PUT", entry + "/title", "{}"],
  ];
  for (const [method, path, body] of allowed) {
    assert.equal(JSON.parse(await ask({ id: 7, method, path, body })).id, 7, `${method} ${path}`);
  }
  assert.equal(calls.mock.callCount(), allowed.length, "one request each, with no separate session check");
  for (const { arguments: [, init] } of calls.mock.calls) {
    const headers = new Headers(init!.headers);
    assert.equal(headers.get(accountHeader), account);
    assert.equal(headers.has("Authorization"), false);
    assert.deepEqual([init!.credentials, init!.redirect, init!.cache], ["same-origin", "manual", "no-store"]);
  }
  calls.mock.resetCalls();
  const refused = [
    ["DELETE", board + "/edit"], ["PATCH", board + "/edit", "{}"], ["GET", board + "/presence"], ["PUT", board + "/presence", "{}"],
    ["POST", board + "/presence/extra", "{}"], ["GET", board + "/comments"], ["DELETE", board + "/comments"], ["POST", board + "/comments/extra", "{}"], ["POST", board + "/edit/presence", "{}"], ["GET", "/api/boards/not-a-uuid/edit"],
    ["GET", board + "/edit?x=1"], ["GET", board + "/edit/../agent"], ["GET", board + "/graph"], ["PUT", board + "/mcp-access", "{}"], ["DELETE", board + "/mcp-access"], ["POST", board + "/mcp-access"],
    ["GET", board + "/mcp-access?scope=edit"], ["POST", board + "/mcp-access", "x".repeat(65)], ["POST", "/mcp", "{}"], ["POST", board + "/agent", "{}"],
    ["POST", "/api/library/import", "{}"], ["GET", "/api/library"], ["GET", list + "&x=1"], ["GET", list.replace("opened", "secret")],
    ["GET", "/api/library?sort=opened&q=a#b&offset=0"], ["DELETE", "/api/library"], ["GET", "/mcp"], ["POST", "/api/notion/disconnect", "{}"],
    ["GET", "https://example.org" + board + "/edit"], ["GET", "//example.org/edit"], ["GET", board + "/edit\n"],
    ["GET", board + "/edit", "{}"], ["PUT", board + "/edit"], ["POST", board + "/presence", "x".repeat(2049)], ["POST", board + "/comments", "x".repeat(16 * 1024 + 1)],
  ];
  for (const [method, path, body] of refused) await assert.rejects(ask({ method, path, body }), `${method} ${path}`);
  // A grant never travels with a signed-in route, and an unpinned session can't use one.
  await assert.rejects(ask({ method: "PUT", path: board + "/edit", body: "{}", token: newOwnerToken() }));
  await assert.rejects(desktopRequest(JSON.stringify({ method: "GET", path: board + "/edit" }), activeSession));
  assert.equal(calls.mock.callCount(), 0);
});

test("a cloud image is read as exact bytes and nothing else passes as one", async t => {
  const bytes = Uint8Array.from({ length: 20_001 }, (_, i) => i % 256);
  const path = `/api/boards/${id}/edit/images/${asset}`;
  let reply = () => new Response(bytes, { headers: { "Content-Type": "image/png" } });
  mockRelay(t, () => reply());
  const { body, ...rest } = JSON.parse(await ask({ method: "GET", path }));
  assert.deepEqual(rest, { status: 200, type: "image/png" });
  assert.deepEqual(new Uint8Array(Buffer.from(body, "base64")), bytes);
  reply = () => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } });
  await assert.rejects(ask({ method: "GET", path }), /expired/);
});

test("a network failure keeps the session, and a lost or changed sign-in ends it", async t => {
  const request = { id: 3, method: "GET", path: `/api/boards/${id}/edit` };
  let answer = (): Response => { throw new TypeError("Failed to fetch"); };
  mockRelay(t, () => answer());
  assert.deepEqual(JSON.parse(await ask(request)), { id: 3, status: 0, body: "" });
  answer = () => new Response("Bad gateway", { status: 502, headers: { "Content-Type": "text/html" } });
  assert.deepEqual(JSON.parse(await ask(request)), { id: 3, status: 502, body: "" });
  answer = () => Response.json({ error: "Not found" }, { status: 404 });
  assert.equal(JSON.parse(await ask(request)).status, 404);
  for (const ended of [
    () => Response.json({ error: "Signed in as another account, or signed out." }, { status: 401 }),
    () => new Response("Sign in", { headers: { "Content-Type": "text/html" } }),
    () => Object.defineProperty(new Response(null), "type", { value: "opaqueredirect" }),
  ]) {
    answer = ended;
    await assert.rejects(ask(request), /expired/);
  }
});

test("the desktop learns only an opaque account, and a changed one stops Share too", async t => {
  let current = account;
  t.mock.method(globalThis, "fetch", (path: string) => path === "/api/desktop-session"
    ? new Response(null, { status: 204, headers: { [accountHeader]: current } }) : Response.json({}));
  const session = { method: "GET", path: "/api/desktop-session" };
  const share = { method: "GET", path: "/api/boards/example", token: newOwnerToken() };
  assert.deepEqual(JSON.parse(JSON.parse(await ask(session)).body), { account });
  assert.equal(JSON.parse(await ask(share)).status, 200);
  current = "c".repeat(64);
  await assert.rejects(ask(session), /another account/);
  await assert.rejects(ask(share), /another account/);
});
