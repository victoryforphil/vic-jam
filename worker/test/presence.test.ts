import assert from "node:assert/strict";
import test from "node:test";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { createBoard } from "../../app/src/board/model.ts";
import { presenceLimit, presenceTtl, type Beat } from "../../app/src/board/presence.ts";
import { Roster } from "../src/presence.ts";
import { startWebRuntime } from "./web-runtime.ts";

const window = (kind: Beat["kind"] = "web", more: Partial<Beat> = {}): Beat =>
  ({ client: crypto.randomUUID(), kind, name: "Point Reyes", visible: true, editing: false, cursor: null, trail: [], ...more });

test("roster: windows expire, stay bounded and can't be moved or removed by another account", t => {
  // Every random ID here spells both short account IDs, so only exact checks can tell them apart.
  let ids = 0;
  t.mock.method(crypto, "randomUUID", () => `0a2a0000-0000-4000-8000-${String(ids++).padStart(12, "0")}`);
  const roster = new Roster(), mine = window(), other = window("desktop"), late = presenceTtl + 1;
  assert.deepEqual(roster.beat("0a", mine, 0).peers, []);
  const { self, peers: [seen] } = roster.beat("0a", other, 0);
  assert.deepEqual(seen, { id: seen.id, kind: "web", name: "Point Reyes", visible: true, editing: false, cursor: null, trail: [], mine: true, color: 0 });
  assert.notEqual(seen.id, mine.client);
  assert.deepEqual(self, { color: 1 });
  // Same window ID and same name, another account: a separate person, whose goodbye removes only itself.
  const twin = roster.beat("2a", { ...mine, cursor: { x: 9, y: 9 } }, 1);
  assert.deepEqual(twin.self, { color: 2 });
  assert.deepEqual(twin.peers.map(peer => peer.mine), [false, false]);
  // Only these fields leave the roster, and no value is an account ID or carries a client ID.
  assert.deepEqual(Object.keys(twin).sort(), ["peers", "self"]);
  for (const peer of twin.peers) assert.deepEqual(Object.keys(peer).sort(), ["color", "cursor", "editing", "id", "kind", "mine", "name", "trail", "visible"]);
  JSON.stringify(twin, (_, value) => {
    if (typeof value === "string") assert.ok(!["0a", "2a"].includes(value) && ![mine.client, other.client].some(client => value.includes(client)), value);
    return value;
  });
  roster.beat("2a", { ...mine, leave: true }, 1);
  assert.deepEqual(roster.beat("0a", other, 2).peers.map(peer => [peer.id, peer.cursor]), [[seen.id, null]]);
  assert.equal(roster.beat("0a", other, presenceTtl).peers.length, 1);
  assert.equal(roster.beat("0a", other, late).peers.length, 0);
  // Every window belongs to someone else, and all still get a seat of their own.
  const seats = Array.from({ length: presenceLimit + 5 }, (_, i) => roster.beat("0" + (i + 16).toString(16), window(), late).self);
  assert.equal(new Set(seats.flatMap(seat => seat ? [seat.color] : [])).size, presenceLimit - 1);
  const full = roster.beat("ff", window(), late);
  assert.deepEqual([full.self, full.peers.length], [undefined, presenceLimit]);
});

test("roster: an agent keeps its place between calls and expires without them", () => {
  const roster = new Roster(), id = crypto.randomUUID();
  const agents = (now: number) => roster.beat("0a", window(), now).peers.filter(peer => peer.kind === "agent");
  roster.attend("0a", id, false, 0);
  const [first] = agents(0);
  roster.attend("0a", id, true, presenceTtl);
  assert.deepEqual(agents(presenceTtl), [{ ...first, editing: true }]);
  assert.equal(agents(2 * presenceTtl).length, 1);
  assert.equal(agents(2 * presenceTtl + 1).length, 0);
});

test("presence: two windows of one account see each other; access, origin and shape are enforced; deletion ends it", { timeout: 45_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const [alice, bob, wrong] = await Promise.all([runtime.assertion("alice-synthetic"), runtime.assertion("bob-synthetic"), runtime.assertion("alice-synthetic", "wrong")]);
  async function call(path: string, method: string, body: unknown, auth?: string, more: Record<string, string> = {}) {
    const headers = new Headers({ Origin: runtime.url, "Content-Type": "application/json", ...(auth && { "Cf-Access-Jwt-Assertion": auth }), ...more });
    for (const [name, value] of Object.entries(more)) if (!value) headers.delete(name);
    const response = await fetch(runtime.url + path, { method, headers, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    return { status: response.status, data: await response.json() as any };
  }
  const board = createBoard("Synthetic bay"), path = `/api/boards/${board.id}/presence`, edit = `/api/boards/${board.id}/edit`;
  const web = window(), desktop = window("desktop", { name: " Ridge\nline\u202e", editing: true, cursor: { x: 12, y: -4 } });
  assert.equal((await call(path, "POST", web, alice)).status, 404);
  assert.equal((await call(edit, "POST", { board }, alice)).status, 201);

  assert.deepEqual((await call(path, "POST", web, alice)).data.peers, []);
  const both = await call(path, "POST", desktop, alice);
  assert.deepEqual(both.data.peers.map(({ id, color, ...peer }: any) => peer), [{ kind: "web", name: "Point Reyes", visible: true, editing: false, cursor: null, trail: [], mine: true }]);
  const seen = (await call(path, "POST", web, alice)).data.peers;
  assert.deepEqual(seen, [{ id: seen[0].id, kind: "desktop", name: "Ridge line", visible: true, editing: true, cursor: { x: 12, y: -4 }, trail: [], mine: true, ...both.data.self }]);
  const guest = (await call(path, "POST", window(), bob)).data;
  assert.deepEqual(guest.peers.map((peer: any) => peer.mine), [false, false]);
  assert.doesNotMatch(JSON.stringify(guest), new RegExp(`alice|${web.client}|${desktop.client}|Synthetic bay`));

  const saved = { ...board, revision: 1, title: "Edited" };
  assert.equal((await call(edit, "PUT", { board: saved, baseRevision: 0, requestId: "one" }, alice)).status, 200);
  assert.equal((await call(path, "POST", web, alice)).data.revision, 1);

  const refused: [string, number, unknown, string | undefined, Record<string, string>?][] = [
    ["no sign-in", 403, web, undefined], ["wrong audience", 403, web, wrong],
    ["no origin", 403, web, alice, { Origin: "" }], ["other origin", 403, web, alice, { Origin: "https://evil.example" }],
    ["local client origin", 403, web, alice, { Origin: "http://localhost:1420" }],
    ["identity in the body", 400, { ...web, identity: "bob" }, alice], ["a name with nothing to see", 400, { ...web, name: "\u200b" }, alice], ["not JSON", 400, "{", alice],
    ["wrong type", 415, web, alice, { "Content-Type": "text/plain" }], ["too large", 413, { ...web, pad: "x".repeat(2100) }, alice],
  ];
  for (const [name, status, body, auth, headers] of refused) assert.equal((await call(path, "POST", body, auth, headers)).status, status, name);
  assert.equal((await call(path, "GET", undefined, alice)).status, 405);
  assert.equal((await call(`${edit}/presence`, "POST", web, alice)).status, 404);

  // A private board has no presence, whoever asks and whatever grant they add.
  const hidden = createBoard("Private synthetic"), token = { Authorization: "Bearer " + newOwnerToken() };
  assert.equal((await call(`/api/boards/${hidden.id}`, "POST", { board: hidden }, alice, token)).status, 201);
  assert.equal((await call(`/api/boards/${hidden.id}/presence`, "POST", web, alice, token)).status, 403);

  await call(path, "POST", { ...desktop, leave: true }, alice);
  assert.deepEqual((await call(path, "POST", web, alice)).data.peers.map((peer: any) => [peer.kind, peer.mine]), [["web", false]]);
  assert.equal((await call(edit, "DELETE", undefined, alice)).status, 200);
  assert.equal((await call(path, "POST", web, alice)).status, 410);
});
