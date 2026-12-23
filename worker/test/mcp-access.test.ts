import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { createBoard } from "../../app/src/board/model.ts";
import { readBeat } from "../../app/src/board/presence.ts";
import { boardGuide } from "../src/board-guide.ts";
import { startWebRuntime } from "./web-runtime.ts";

const day = 24 * 60 * 60 * 1000;
const issuer = "https://vic-jam-synthetic.cloudflareaccess.com";
const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: {
  protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "vic-jam-mcp-access", version: "1.0.0" },
} };
type Rooms = { BOARDS: { getByName(name: string): {
  expireMcpAccess(): Promise<void>;
  graph(session: object): Promise<any>;
  agent(session: object, review: undefined, batch: object, fingerprint: string): Promise<any>;
} } };

async function setup(t: test.TestContext) {
  const runtime = await startWebRuntime({ origin: "https://vicjam.test", bindings: {}, entryPoint: new URL("./mcp-runtime.mjs", import.meta.url),
    upstream: "function upstream() { return new Response(null, { status: 404 }); }" });
  t.after(runtime.stop);
  const [alice, bob] = await Promise.all([runtime.assertion("alice-synthetic"), runtime.assertion("bob-synthetic")]);

  async function api(path: string, method: string, auth?: string, body?: unknown, more: Record<string, string> = {}) {
    const headers = new Headers({ Origin: runtime.url, "Content-Type": "application/json", ...(auth && { "Cf-Access-Jwt-Assertion": auth }), ...more });
    for (const [name, value] of Object.entries(more)) if (!value) headers.delete(name);
    const response = await fetch(runtime.url + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    return { status: response.status, data: await response.json() as any };
  }
  async function drawing(auth = alice) {
    const board = createBoard("Synthetic bay");
    assert.equal((await api(`/api/boards/${board.id}/edit`, "POST", auth, { board })).status, 201);
    return board;
  }
  const allow = async (id: string, scope: string, auth = alice) => {
    const answer = await api(`/api/boards/${id}/mcp-access`, "POST", auth, { scope });
    assert.equal(answer.status, 200);
    return answer.data;
  };
  function probe(auth: string | undefined, headers: Record<string, string>, body: object = init) {
    return fetch(runtime.url + "/mcp", { method: "POST", redirect: "error", headers: {
      Accept: "application/json, text/event-stream", "Content-Type": "application/json",
      ...(auth && { "Cf-Access-Jwt-Assertion": auth }), ...headers,
    }, body: JSON.stringify(body) });
  }
  async function refused(status: number, code: string, auth: string | undefined, headers: Record<string, string>) {
    const response = await probe(auth, headers), data = await response.json() as any;
    assert.deepEqual([response.status, data.code], [status, code]);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return data;
  }
  async function connect(board: string, auth = alice, agent: string = crypto.randomUUID(), more: Record<string, string> = {}) {
    const client = new Client({ name: "vic-jam-test", version: "1.0.0" });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", runtime.url), { requestInit: { redirect: "error", headers: {
      "Cf-Access-Jwt-Assertion": auth, "X-Vic-Jam-Board-ID": board, "X-Vic-Jam-Agent": agent, ...more,
    } } }));
    return client;
  }
  async function call(client: Client, name: string, args: Record<string, unknown> = {}, code?: string) {
    const result = await client.callTool({ name, arguments: args }), data = result.structuredContent as any;
    assert.equal(data?.code, code);
    assert.equal(result.isError === true, code !== undefined);
    return data;
  }
  const window = () => ({ client: crypto.randomUUID() as string, kind: "web", name: "Point Reyes", visible: true, editing: false, cursor: null, trail: [] });
  const peers = async (id: string, auth = alice, beat: object = window()) => {
    const answer = await api(`/api/boards/${id}/presence`, "POST", auth, beat);
    assert.equal(answer.status, 200);
    return answer.data.peers as any[];
  };
  const agents = async (id: string, auth = alice) => (await peers(id, auth)).filter(peer => peer.kind === "agent");
  return { runtime, alice, bob, api, drawing, allow, probe, refused, connect, call, window, peers, agents };
}

const box = (id: string) => ({ type: "create", node: { id, type: "box", x: 0, y: 0, width: 100, height: 40, label: id } });
const batch = (baseRevision: number, requestId: string, ...edits: object[]) => ({ baseRevision, requestId, actor: "MCP synthetic", edits });
const code = (status: number) => (error: unknown) => error instanceof StreamableHTTPError && error.code === status;

test("MCP access setting: off by default, 24 hours, one account and drawing, strict origin", { timeout: 45_000 }, async t => {
  const { runtime, alice, bob, api, drawing, allow } = await setup(t);
  const board = await drawing(), other = await drawing(), path = `/api/boards/${board.id}/mcp-access`, off = { scope: "off", expiresAt: 0 };
  assert.deepEqual(await api(path, "GET", alice), { status: 200, data: off });
  for (const scope of ["read", "edit"]) {
    const from = Date.now(), set = await allow(board.id, scope), to = Date.now();
    assert.deepEqual(Object.keys(set).sort(), ["expiresAt", "scope"]);
    assert.equal(set.scope, scope);
    assert.ok(set.expiresAt >= from + day && set.expiresAt <= to + day);
    // A same-origin GET from a browser has no Origin header.
    assert.deepEqual((await api(path, "GET", alice, undefined, { Origin: "" })).data, set);
  }
  assert.deepEqual((await api(path, "GET", bob)).data, off);
  assert.deepEqual((await api(`/api/boards/${other.id}/mcp-access`, "GET", alice)).data, off);

  const edit = { scope: "edit" }, expired = await runtime.assertion("bob-synthetic", undefined, { expires: 1 });
  const refusals: [string, number, unknown, string | undefined, Record<string, string>?][] = [
    ["no sign-in", 403, edit, undefined], ["expired sign-in", 403, edit, expired],
    ["wrong audience", 403, edit, await runtime.assertion("bob-synthetic", "wrong")], ["service identity", 403, edit, await runtime.assertion("")],
    ["no origin", 403, edit, bob, { Origin: "" }], ["other origin", 403, edit, bob, { Origin: "https://evil.example" }],
    ["opaque origin", 403, edit, bob, { Origin: "null" }], ["local client origin", 403, edit, bob, { Origin: "http://localhost:1420" }],
    ["another account pinned", 401, edit, bob, { "X-Vic-Jam-Account": "0".repeat(64) }],
    ["unknown scope", 400, { scope: "owner" }, bob], ["identity in the body", 400, { ...edit, identity: "bob" }, bob], ["expiry in the body", 400, { ...edit, expiresAt: 1 }, bob],
    ["a list", 400, ["edit"], bob], ["no scope", 400, {}, bob], ["not JSON", 400, "{", bob],
    ["wrong type", 415, edit, bob, { "Content-Type": "text/plain" }], ["too large", 413, { ...edit, pad: "x".repeat(300) }, bob],
  ];
  for (const [name, status, body, auth, headers] of refusals) assert.equal((await api(path, "POST", auth, body, headers)).status, status, name);
  assert.equal((await api(path, "GET", bob, undefined, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await api(path, "PUT", bob, edit)).status, 405);
  assert.equal((await api(`/api/boards/${board.id}/edit/mcp-access`, "POST", bob, edit)).status, 404);
  assert.equal((await api("/api/boards/not-a-uuid/mcp-access", "POST", bob, edit)).status, 404);
  assert.equal((await api(`/api/boards/${crypto.randomUUID()}/mcp-access`, "POST", bob, edit)).status, 404);
  assert.deepEqual((await api(path, "GET", bob)).data, off, "No refused request turns access on");

  // A private board keeps its own grants, whoever asks and whatever grant they add.
  const hidden = createBoard("Private synthetic"), grant = { Authorization: "Bearer " + newOwnerToken() };
  assert.equal((await api(`/api/boards/${hidden.id}`, "POST", alice, { board: hidden }, grant)).status, 201);
  for (const method of ["GET", "POST"]) {
    assert.equal((await api(`/api/boards/${hidden.id}/mcp-access`, method, alice, method === "POST" ? edit : undefined, grant)).status, 403);
  }

  assert.deepEqual(await allow(board.id, "off"), off);
  assert.deepEqual((await api(path, "GET", alice)).data, off);
  assert.equal((await api(`/api/boards/${board.id}/edit`, "DELETE", alice)).status, 200);
  assert.equal((await api(path, "POST", alice, edit)).status, 410);
});

test("MCP on a signed-in drawing: guide, graph, edit, replay, stale and downgrade", { timeout: 45_000 }, async t => {
  const { api, alice, drawing, allow, connect, call } = await setup(t);
  const board = await drawing(), saved = async () => (await api(`/api/boards/${board.id}/edit`, "GET", alice)).data.board;
  await allow(board.id, "read");
  const reader = await connect(board.id);
  assert.deepEqual((await reader.listTools()).tools.map(tool => tool.name), ["board_guide", "board_graph", "board_preview", "board_commit"]);
  assert.deepEqual((await reader.callTool({ name: "board_guide", arguments: {} })).content, [{ type: "text", text: boardGuide }]);
  await call(reader, "board_guide", { topic: "all" }, "INVALID_ARGUMENTS");
  assert.equal((await call(reader, "board_graph")).graph.revision, 0);
  await call(reader, "board_graph", { sectionId: "missing" }, "SECTION_NOT_FOUND");
  await call(reader, "board_preview", batch(0, "one", box("radio")), "EDIT_ACCESS_REQUIRED");
  await call(reader, "board_commit", batch(0, "one", box("radio")), "EDIT_ACCESS_REQUIRED");
  assert.equal((await saved()).revision, 0);

  // The exact link works like the bare ID.
  await allow(board.id, "edit");
  const writer = await connect(`https://jam.victoryfor.dev/b/${board.id}`), first = batch(0, "one", box("radio"));
  const preview = await call(writer, "board_preview", first);
  assert.deepEqual([preview.preview, preview.revision, preview.createdIds], [true, 1, ["radio"]]);
  assert.equal((await saved()).revision, 0);
  const committed = await call(writer, "board_commit", first);
  assert.deepEqual(Object.keys(committed).sort(), ["actor", "boardId", "createdIds", "graph", "preview", "replayed", "requestId", "revision"]);
  assert.deepEqual([committed.boardId, committed.revision, committed.actor, committed.replayed], [board.id, 1, "MCP synthetic", false]);
  assert.deepEqual((await saved()).nodes.map((node: any) => node.id), ["radio"]);

  // A retry stays the same request after a reconnect with a new session ID.
  const again = await connect(board.id);
  assert.deepEqual(await call(again, "board_commit", first), { ...committed, replayed: true });
  await call(again, "board_commit", batch(1, "one", box("other")), "CONFLICT");
  assert.equal((await call(writer, "board_commit", batch(0, "two", box("late")), "STALE_REVISION")).revision, 1);
  await call(writer, "board_commit", batch(1, "three", { type: "updateNode", id: "radio", patch: { unexpected: true } }), "INVALID_EDITS");
  await call(writer, "board_commit", { ...batch(1, "four", box("late")), boardId: board.id }, "INVALID_ARGUMENTS");
  assert.equal((await saved()).revision, 1);

  // A pin on an item that an agent removes keeps its place, as it does after a save in the editor.
  const pin = { op: "start", thread: crypto.randomUUID(), id: crypto.randomUUID(), name: "Point Reyes", body: "Why?", at: { x: 5, y: 5 }, target: "radio", spot: { x: 1, y: 1 }, since: 0 };
  assert.equal((await api(`/api/boards/${board.id}/comments`, "POST", alice, pin)).status, 200);
  await call(writer, "board_commit", batch(1, "five", { type: "delete", id: "radio" }));
  assert.deepEqual((await api(`/api/boards/${board.id}/comments`, "POST", alice, { op: "read", since: 0 })).data.threads[0].at, { x: 100, y: 40 });

  // A downgrade counts for a connection that is already open, also for a retry of its own commit.
  await allow(board.id, "read");
  await call(writer, "board_commit", first, "EDIT_ACCESS_REQUIRED");
  await call(writer, "board_preview", batch(2, "six", box("late")), "EDIT_ACCESS_REQUIRED");
  assert.equal((await call(writer, "board_graph")).graph.revision, 2);
});

test("MCP access ends on revocation, expiry and deletion, and never crosses accounts, drawings or grants", { timeout: 45_000 }, async t => {
  const { runtime, alice, bob, api, drawing, allow, probe, refused, connect, call } = await setup(t);
  const board = await drawing(), other = await drawing(), agent = crypto.randomUUID(), rooms = await runtime.bindings<Rooms>();
  const target = { "X-Vic-Jam-Board-ID": board.id, "X-Vic-Jam-Agent": agent };
  assert.match((await refused(403, "MCP_ACCESS_REQUIRED", alice, target)).message, /turn on MCP access/);
  await allow(board.id, "edit");
  const writer = await connect(board.id), first = batch(0, "one", box("radio"));
  await call(writer, "board_commit", first);

  // Setup errors name the header to fix.
  await refused(403, "ACCESS_REQUIRED", undefined, target);
  await refused(403, "ACCESS_REQUIRED", await runtime.assertion(""), target);
  await refused(403, "ORIGIN_DENIED", alice, { ...target, Origin: "https://evil.example" });
  for (const id of ["", "agent-1", agent.toUpperCase().replace(/^./, "A"), "00000000-0000-1000-8000-000000000000"]) await refused(400, "AGENT_ID_REQUIRED", alice, { ...target, "X-Vic-Jam-Agent": id });
  const link = `https://jam.victoryfor.dev/b/${board.id}`;
  for (const id of ["", "rfc-18", link + "/", link + "?x=1", link + "#view=1", link.replace("https", "http"), link.replace("jam.", "jam.evil.")]) {
    await refused(400, "BOARD_ID_REQUIRED", alice, { ...target, "X-Vic-Jam-Board-ID": id });
  }
  await refused(403, "BOARD_ACCESS_DENIED", alice, { ...target, "X-Vic-Jam-Board-ID": crypto.randomUUID() });
  assert.equal((await fetch(runtime.url + "/mcp", { headers: { ...target, "Cf-Access-Jwt-Assertion": alice } })).status, 405);
  const leaked = await probe(alice, target, { ...init, id: alice });
  assert.deepEqual([leaked.status, (await leaked.json() as any).code], [400, "PRIVATE_DATA_IN_BODY"]);

  // Alice's choice covers neither Bob nor her other drawing. Bob's own access can't replay her receipt.
  await refused(403, "MCP_ACCESS_REQUIRED", bob, target);
  await refused(403, "MCP_ACCESS_REQUIRED", alice, { ...target, "X-Vic-Jam-Board-ID": other.id });
  await allow(board.id, "edit", bob);
  await call(await connect(board.id, bob), "board_commit", first, "CONFLICT");

  // Private grants and signed-in access stay apart, also with a session ID on the request.
  const hidden = createBoard("Private synthetic"), grant = { Authorization: "Bearer " + newOwnerToken() };
  assert.equal((await api(`/api/boards/${hidden.id}`, "POST", alice, { board: hidden }, grant)).status, 201);
  await refused(403, "BOARD_ACCESS_DENIED", alice, { ...target, "X-Vic-Jam-Board-ID": hidden.id });
  await refused(403, "BOARD_ACCESS_DENIED", alice, { ...target, ...grant });
  await refused(401, "BOARD_GRANT_REQUIRED", alice, { ...target, Authorization: "Bearer wrong" });
  await refused(401, "BOARD_GRANT_REQUIRED", alice, { "X-Vic-Jam-Board-ID": board.id });
  const owner = await connect(hidden.id, alice, agent, grant);
  assert.deepEqual((await owner.listTools()).tools.map(tool => tool.name), ["board_graph", "board_preview", "board_commit"]);
  await call(owner, "board_guide", {}, "UNKNOWN_TOOL");
  await call(owner, "board_commit", first, "REVIEW_GRANT_REQUIRED");

  // The room checks again by itself, so a call that passed the first check just before the change is still refused.
  const room = rooms.BOARDS.getByName(board.id), session = { identity: createHash("sha256").update(JSON.stringify([issuer, "alice-synthetic"])).digest("hex"), agent };
  const late = { ...batch(1, "late", box("late")), preview: false };
  assert.equal((await room.graph(session)).status, 200);
  await allow(board.id, "off");
  assert.equal((await room.graph(session)).code, "MCP_ACCESS_REQUIRED");
  assert.equal((await room.agent(session, undefined, late, "f")).code, "MCP_ACCESS_REQUIRED");
  await assert.rejects(call(writer, "board_graph"), code(403));
  await assert.rejects(call(writer, "board_commit", first), code(403));
  await call(await connect(board.id, bob), "board_graph");

  await allow(board.id, "edit");
  await call(writer, "board_graph");
  await room.expireMcpAccess();
  assert.deepEqual((await api(`/api/boards/${board.id}/mcp-access`, "GET", alice)).data, { scope: "off", expiresAt: 0 });
  assert.equal((await room.agent(session, undefined, late, "f")).code, "MCP_ACCESS_REQUIRED");
  await assert.rejects(call(writer, "board_commit", first), code(403));
  await refused(403, "MCP_ACCESS_REQUIRED", alice, target);
  assert.equal((await api(`/api/boards/${board.id}/edit`, "GET", alice)).data.board.revision, 1);

  await allow(board.id, "edit");
  assert.equal((await api(`/api/boards/${board.id}/edit`, "DELETE", alice)).status, 200);
  await refused(410, "BOARD_DELETED", alice, target);
  assert.equal((await room.graph(session)).status, 410);
});

test("MCP presence: only a successful board tool lists an agent, and no window can pose as one", { timeout: 45_000 }, async t => {
  const { alice, bob, api, drawing, allow, connect, call, window, peers, agents } = await setup(t);
  const board = await drawing(), id = crypto.randomUUID();
  await allow(board.id, "read");
  const client = await connect(board.id, alice, id);
  await client.listTools();
  await call(client, "board_guide");
  await call(client, "board_commit", batch(0, "one", box("radio")), "EDIT_ACCESS_REQUIRED");
  await call(client, "board_graph", { sectionId: "missing" }, "SECTION_NOT_FOUND");
  assert.deepEqual(await agents(board.id), []);

  await call(client, "board_graph");
  const [seen] = await agents(board.id);
  assert.deepEqual(seen, { id: seen.id, kind: "agent", name: "MCP", mine: true, visible: true, editing: false, cursor: null, trail: [], color: seen.color });
  await allow(board.id, "edit");
  await call(client, "board_commit", batch(0, "one", box("radio")));
  assert.deepEqual(await agents(board.id), [{ ...seen, editing: true }], "One session keeps one place");
  const [guest] = await agents(board.id, bob);
  assert.equal(guest.mine, false);
  assert.ok(!JSON.stringify(guest).includes(id));

  // A window can't use the kind, and a window that reuses the session ID neither replaces nor removes the agent.
  const spoof = { ...window(), kind: "agent", name: "MCP" };
  assert.equal(readBeat(spoof), undefined);
  assert.equal((await api(`/api/boards/${board.id}/presence`, "POST", alice, spoof)).status, 400);
  assert.deepEqual((await peers(board.id, alice, { ...window(), client: id })).filter(peer => peer.kind === "agent").map(peer => peer.id), [seen.id]);
  await peers(board.id, alice, { ...window(), client: id, leave: true });
  assert.deepEqual((await agents(board.id)).map(peer => peer.id), [seen.id]);

  await allow(board.id, "read", bob);
  await call(await connect(board.id, bob), "board_graph");
  assert.equal((await agents(board.id)).length, 2);
  await allow(board.id, "off");
  assert.deepEqual((await agents(board.id)).map(peer => peer.mine), [false], "Turning access off removes only this account's agents");
});
