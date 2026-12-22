import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: {
  protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "vic-jam-mcp-test", version: "1.0.0" },
} };

test("Wrangler /mcp: SDK negotiation, API parity, guarded writes and revocation", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vic-jam-mcp-"));
  const worker = await start(dir);
  t.after(async () => { await worker.stop(); await rm(dir, { recursive: true, force: true }); });
  const url = new URL("/mcp", worker.url);
  const owner = newOwnerToken(), viewer = newOwnerToken(), otherViewer = newOwnerToken();
  const fixture = JSON.parse(await readFile(new URL("../../app/test/graph-board.json", import.meta.url), "utf8"));
  const board = validateBoard({ ...fixture, id: "mcp-rfc" });
  const other = validateBoard({ ...fixture, id: "mcp-other" });
  await worker.client.create(board, owner);
  await worker.client.allowViewer(board.id, owner, viewer);
  const otherOwner = newOwnerToken();
  await worker.client.create(other, otherOwner);
  await worker.client.allowViewer(other.id, otherOwner, otherViewer);

  const boardHeaders = { "X-Vic-Jam-Board-ID": board.id, Authorization: `Bearer ${owner}` };
  const seenMethods = new Set<string>();
  async function connect(token: string, review?: string) {
    const client = new Client({ name: "vic-jam-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { ...boardHeaders, Authorization: `Bearer ${token}`, ...(review && { "X-Vic-Jam-Review-Grant": review }) }, redirect: "error" },
      fetch: async (input, options) => {
        if (options?.method === "POST" && typeof options.body === "string") seenMethods.add(JSON.parse(options.body).method);
        const response = await fetch(input, { ...options, redirect: "error" });
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.has("mcp-session-id"), false);
        assert.equal(response.headers.has("access-control-allow-origin"), false);
        return response;
      },
    });
    t.after(() => client.close());
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.name, "vic-jam");
    assert.equal(transport.protocolVersion, "2025-11-25");
    return client;
  }
  function probe(headers: Record<string, string>, body: object = init) {
    return fetch(url, { method: "POST", redirect: "error", headers: {
      Accept: "application/json, text/event-stream", "Content-Type": "application/json", ...headers,
    }, body: JSON.stringify(body) });
  }
  async function api(path: string, token: string, body?: object) {
    const response = await fetch(`${worker.url}/api/boards/${board.id}${path}`, {
      method: body ? "POST" : "GET", redirect: "error", headers: {
        Authorization: `Bearer ${token}`, "Content-Type": "application/json",
      }, body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  function privateDataAbsent(result: unknown) {
    const text = JSON.stringify(result);
    assert.ok([owner, viewer, otherOwner, otherViewer, "#view=", "reviewUrl", "reviewToken"].every(value => !text.includes(value)),
      "MCP must not return private review links or credentials");
  }
  async function call(client: Client, name: string, args: Record<string, unknown>, code?: string) {
    const result = await client.callTool({ name, arguments: args });
    privateDataAbsent(result);
    assert.equal(result.isError === true, code !== undefined);
    const data = result.structuredContent as Record<string, unknown>;
    assert.equal(data.code, code);
    return data;
  }

  assert.equal((await probe({ "X-Vic-Jam-Board-ID": board.id })).status, 401);
  assert.equal((await probe({ ...boardHeaders, Origin: "https://other.invalid" })).status, 403);
  const mismatched = await probe({ ...boardHeaders, "X-Vic-Jam-Board-ID": other.id });
  assert.equal(mismatched.status, 403);
  assert.equal((await mismatched.json()).code, "BOARD_ACCESS_DENIED");

  const reader = await connect(viewer);
  const writer = await connect(owner, viewer);
  const missingReview = await connect(owner);
  const wrongReview = await connect(owner, otherViewer);
  const listing = await reader.listTools();
  privateDataAbsent(listing);
  assert.deepEqual(listing.tools.map(tool => tool.name), ["board_graph", "board_preview", "board_commit"]);
  assert.deepEqual(await call(reader, "board_graph", {}), await api("/graph", viewer));
  assert.deepEqual(await call(reader, "board_graph", { sectionId: "inner" }), await api("/graph?section=inner", viewer));
  await call(reader, "board_graph", { boardId: other.id }, "INVALID_ARGUMENTS");

  const batch = { baseRevision: board.revision, requestId: "mcp-validation", actor: "MCP synthetic",
    edits: [{ type: "create", node: { id: "checks", type: "box", parentId: "inner", x: 305, y: 230, width: 100, height: 40, label: "Check" } }] };
  await call(reader, "board_commit", batch, "REVIEW_GRANT_REQUIRED");
  const attemptedWriter = await connect(viewer, viewer);
  await call(attemptedWriter, "board_preview", batch, "BOARD_ACCESS_DENIED");
  await call(attemptedWriter, "board_commit", batch, "BOARD_ACCESS_DENIED");
  await call(missingReview, "board_preview", batch, "REVIEW_GRANT_REQUIRED");
  await call(wrongReview, "board_commit", batch, "BOARD_ACCESS_DENIED");

  const invalid = "unexpected-user-field";
  const invalidCall = await call(writer, "board_preview", { ...batch, edits: [{ type: "updateNode", id: "worker", patch: { [invalid]: true } }] }, "INVALID_EDITS");
  assert.ok(!JSON.stringify(invalidCall).includes(invalid));
  const leakedInput = await probe({ ...boardHeaders, "X-Vic-Jam-Review-Grant": viewer }, { ...init, id: viewer });
  assert.equal(leakedInput.status, 400);
  privateDataAbsent(await leakedInput.json());
  const preview = await call(writer, "board_preview", batch);
  const { reviewUrl: _privateLink, ...apiPreview } = await api("/agent", owner, { ...batch, reviewToken: viewer, preview: true });
  assert.deepEqual(preview, apiPreview);
  assert.deepEqual(await worker.client.read(board.id, owner), board);
  assert.deepEqual(await api("/agent", owner), { records: [] });

  const committed = await call(writer, "board_commit", batch);
  assert.equal(committed.revision, board.revision + 1);
  assert.equal(committed.actor, batch.actor);
  assert.deepEqual(committed.createdIds, ["checks"]);
  assert.deepEqual(await call(writer, "board_commit", batch), { ...committed, replayed: true });
  const { reviewUrl: _privateReplayLink, ...apiReplay } = await api("/agent", owner, { ...batch, reviewToken: viewer, preview: false });
  assert.deepEqual(apiReplay, { ...committed, replayed: true });
  const stale = await call(writer, "board_commit", { ...batch, requestId: "mcp-stale" }, "STALE_REVISION");
  assert.equal(stale.revision, committed.revision);
  assert.equal((await worker.client.read(board.id, owner)).nodes.filter(node => node.id === "checks").length, 1);

  await worker.client.revokeViewer(board.id, owner);
  const revoked = await probe({ ...boardHeaders, Authorization: `Bearer ${viewer}` });
  assert.equal(revoked.status, 403);
  privateDataAbsent(await revoked.json());
  await assert.rejects(reader.callTool({ name: "board_graph", arguments: {} }),
    error => error instanceof StreamableHTTPError && error.code === 403);
  await call(writer, "board_commit", batch, "BOARD_ACCESS_DENIED");
  assert.deepEqual([...seenMethods].sort(), ["initialize", "notifications/initialized", "tools/call", "tools/list"]);
  t.diagnostic("MCP 2025-11-25: initialize → tools/list → tools/call (board_graph, board_preview, board_commit); no session ID.");
});

test("Wrangler /mcp requires Access when the loopback override is off", { timeout: 30_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vic-jam-mcp-access-"));
  const worker = await start(dir, false);
  t.after(async () => { await worker.stop(); await rm(dir, { recursive: true, force: true }); });
  const response = await fetch(worker.url + "/mcp", {
    method: "POST", redirect: "error", headers: {
      Accept: "application/json, text/event-stream", "Content-Type": "application/json",
      Authorization: `Bearer ${newOwnerToken()}`, "X-Vic-Jam-Board-ID": "synthetic",
    }, body: JSON.stringify(init),
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).code, "ACCESS_REQUIRED");
});
