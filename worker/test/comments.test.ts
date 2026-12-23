import assert from "node:assert/strict";
import test from "node:test";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { pageSize, replyLimit } from "../../app/src/board/comments.ts";
import { createBoard, type Board, type BoardNode } from "../../app/src/board/model.ts";
import { startWebRuntime } from "./web-runtime.ts";

const box = (id: string, x = 0): BoardNode => ({ id, type: "box", x, y: 0, width: 200, height: 100, label: id, fill: "#ffffff" });

async function setup(t: test.TestContext) {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const [alice, bob, wrong] = await Promise.all([runtime.assertion("alice-synthetic"), runtime.assertion("bob-synthetic"), runtime.assertion("alice-synthetic", "wrong")]);
  async function call(path: string, method: string, body: unknown, auth?: string, more: Record<string, string> = {}) {
    const headers = new Headers({ Origin: runtime.url, "Content-Type": "application/json", ...(auth && { "Cf-Access-Jwt-Assertion": auth }), ...more });
    for (const [name, value] of Object.entries(more)) if (!value) headers.delete(name);
    const response = await fetch(runtime.url + path, { method, headers, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    return { status: response.status, data: await response.json() as any };
  }
  const board = createBoard("Synthetic bay"), room = `/api/boards/${board.id}`;
  assert.equal((await call(room + "/edit", "POST", { board }, alice)).status, 201);
  let current: Board = board;
  return {
    alice, bob, wrong, call, room, board,
    say: (auth: string, body: object) => call(room + "/comments", "POST", { since: 0, ...body }, auth),
    read: async (auth = alice) => (await call(room + "/edit", "GET", undefined, auth)).data.board as Board,
    async save(nodes: BoardNode[]) {
      const next = { ...current, nodes, revision: current.revision + 1 };
      const { status } = await call(room + "/edit", "PUT", { board: next, baseRevision: current.revision, requestId: crypto.randomUUID() }, alice);
      assert.equal(status, 200);
      current = next;
    },
    beat: (auth: string) => call(room + "/presence", "POST", { client: crypto.randomUUID(), kind: "web", name: "Bodie", visible: true, editing: false, cursor: null, trail: [] }, auth),
  };
}
const start = (body = "Why two radios?", more = {}) => ({ op: "start", thread: crypto.randomUUID(), id: crypto.randomUUID(), name: "Point Reyes", body, at: { x: 10, y: 20 }, ...more });

test("two editors share a conversation; authors come from the sign-in and the drawing never changes", { timeout: 45_000 }, async t => {
  const { alice, bob, say, beat, read, save, call, room, board } = await setup(t);
  await save([box("radio")]);
  const row = async () => (await call("/api/library/refresh", "POST", { ids: [board.id] }, alice)).data.rows[0];
  assert.equal((await call("/api/library/entries", "POST", { id: board.id, title: board.title }, alice)).status, 201);
  const before = await read(), edited = await row();
  assert.ok(edited.updatedAt);
  assert.equal((await beat(bob)).data.comments, 0);
  assert.deepEqual((await say(bob, { op: "read" })).data, { version: 0, more: false, threads: [], comments: [] });

  const first = start("Why two radios?\nOne is spare.", { target: "radio", spot: { x: 1, y: 0 } });
  const posted = await say(alice, first);
  assert.equal(posted.status, 200);
  assert.deepEqual(posted.data.threads, [{ id: first.thread, version: 1, at: { x: 10, y: 20 }, target: "radio", spot: { x: 1, y: 0 } }]);
  assert.equal((await beat(bob)).data.comments, 1);
  const seen = (await say(bob, { op: "read" })).data;
  const { time } = seen.comments[0];
  assert.ok(Math.abs(Date.now() - time) < 60_000);
  assert.deepEqual(seen.comments, [{ id: first.id, thread: first.thread, body: "Why two radios?\nOne is spare.", author: 1, name: "Point Reyes", mine: false, time }]);

  // The same name from another account is another author. Only the change since version 1 comes back.
  const reply = { op: "reply", thread: first.thread, id: crypto.randomUUID(), name: "Point Reyes", body: "Range test" };
  const answered = (await say(bob, { ...reply, since: 1 })).data;
  assert.deepEqual(answered.comments.map((c: any) => [c.author, c.mine, c.body]), [[2, true, "Range test"]]);
  assert.equal(answered.version, 2);

  // A repeat after a lost answer adds nothing. The same IDs with other words, or from someone else, are refused.
  for (const step of [first, first]) assert.deepEqual((await say(alice, step)).data.version, 2);
  assert.equal((await say(bob, reply)).data.comments.length, 2);
  assert.equal((await say(alice, { ...first, body: "Other" })).status, 409);
  assert.equal((await say(bob, first)).status, 409);
  assert.equal((await say(bob, start("x", { thread: first.thread }))).status, 409);
  assert.equal((await say(alice, { ...reply, id: crypto.randomUUID(), thread: crypto.randomUUID() })).status, 404);

  // Either editor can resolve and reopen. Whoever was first keeps the credit.
  const resolved = (await say(bob, { op: "resolve", thread: first.thread, name: "Bodie" })).data.threads[0];
  assert.deepEqual([resolved.resolved.name, resolved.resolved.author, resolved.resolved.mine], ["Bodie", 2, true]);
  const again = (await say(alice, { op: "resolve", thread: first.thread, name: "Late" })).data;
  assert.deepEqual([again.version, again.threads[0].resolved.name, again.threads[0].resolved.mine], [3, "Bodie", false]);
  assert.equal((await say(alice, { op: "reopen", thread: first.thread, name: "Point Reyes" })).data.threads[0].resolved, undefined);

  assert.deepEqual(await read(), before);
  assert.deepEqual(await row(), edited);
  const everything = JSON.stringify([(await say(alice, { op: "read" })).data, (await beat(alice)).data, await read()]);
  assert.doesNotMatch(everything, /synthetic\b.*sub|alice|bob|identity|cloudflareaccess/);
  assert.doesNotMatch(JSON.stringify(await read()), /Range test/);
  assert.equal((await call(room + "/edit", "DELETE", undefined, alice)).status, 200);
  assert.equal((await say(alice, { op: "read" })).status, 410);
});

test("sign-in, origin, shape and board kind are enforced on every step, reads included", { timeout: 45_000 }, async t => {
  const { alice, wrong, call, room, board } = await setup(t);
  const read = { op: "read", since: 0 }, post = { since: 0, ...start() };
  const refused: [string, number, unknown, string | undefined, Record<string, string>?][] = [
    ["wrong audience", 403, post, wrong], ["no origin", 403, post, alice, { Origin: "" }], ["other origin", 403, read, alice, { Origin: "https://evil.example" }],
    ["local client origin", 403, read, alice, { Origin: "http://localhost:1420" }], ["no sign-in", 403, read, undefined],
    ["a review or owner grant", 403, read, undefined, { Authorization: "Bearer " + newOwnerToken() }],
    ["an author in the body", 400, { ...post, author: 1 }, alice], ["an unknown step", 400, { ...read, op: "delete" }, alice], ["not JSON", 400, "{", alice],
    ["wrong type", 415, read, alice, { "Content-Type": "text/plain" }], ["too large", 413, { ...post, body: "x".repeat(17_000) }, alice],
  ];
  for (const [name, status, body, auth, headers] of refused) assert.equal((await call(room + "/comments", "POST", body, auth, headers)).status, status, name);
  for (const method of ["GET", "PUT", "DELETE"]) assert.equal((await call(room + "/comments", method, read, alice)).status, 405, method);
  assert.equal((await call(room + "/edit/comments", "POST", read, alice)).status, 404);
  assert.equal((await call(`/api/boards/${crypto.randomUUID()}/comments`, "POST", post, alice)).status, 404);
  // A privately owned board, published or not, takes no comments from anyone, whatever grant they hold.
  const hidden = createBoard("Private synthetic"), token = newOwnerToken(), viewerToken = newOwnerToken();
  const own = { Authorization: "Bearer " + token };
  assert.equal((await call(`/api/boards/${hidden.id}`, "POST", { board: hidden }, alice, own)).status, 201);
  assert.equal((await call(`/api/boards/${hidden.id}/viewer`, "PUT", { viewerToken }, alice, own)).status, 200);
  for (const grant of [token, viewerToken]) assert.equal((await call(`/api/boards/${hidden.id}/comments`, "POST", post, alice, { Authorization: "Bearer " + grant })).status, 403);
  assert.notEqual(board.id, hidden.id);
});

test("a pin keeps the last place of an item that a save removes, and a long history arrives in pages", { timeout: 60_000 }, async t => {
  const { alice, say, save, beat } = await setup(t);
  await save([box("radio"), box("relay", 400)]);
  const pinned = start("On the radio", { target: "radio", spot: { x: 0.5, y: 1 } }), early = start("Not saved yet", { target: "draft", spot: { x: 0, y: 0 } });
  await say(alice, pinned);
  await say(alice, early);
  const state = async () => new Map((await say(alice, { op: "read" })).data.threads.map((thread: any) => [thread.id, thread]) as [string, any][]);
  await save([box("radio", 1000), box("relay", 400)]);
  assert.equal((await beat(alice)).data.comments, 2, "a move changes no comment");
  await save([box("relay", 400)]);
  let threads = await state();
  assert.deepEqual(threads.get(pinned.thread).at, { x: 1100, y: 100 });
  assert.equal(threads.get(pinned.thread).target, "radio");
  assert.deepEqual(threads.get(early.thread).at, { x: 10, y: 20 });
  // Later saves without the item leave it alone. Undo brings the item back, and a second removal counts again.
  const { version } = (await say(alice, { op: "read" })).data;
  await save([box("relay", 0)]);
  assert.equal((await beat(alice)).data.comments, version);
  await save([box("relay"), box("radio", 50)]);
  await save([box("relay")]);
  threads = await state();
  assert.deepEqual(threads.get(pinned.thread).at, { x: 150, y: 100 });

  for (let i = 1; i < replyLimit; i++) {
    assert.equal((await say(alice, { op: "reply", thread: pinned.thread, id: crypto.randomUUID(), name: "Bodie", body: `Reply ${i}`, since: 1e6 })).status, 200);
  }
  assert.equal((await say(alice, { op: "reply", thread: pinned.thread, id: crypto.randomUUID(), name: "Bodie", body: "Too many" })).status, 409);
  const page = (await say(alice, { op: "read" })).data;
  assert.deepEqual([page.comments.length, page.more, page.threads.length], [pageSize, true, 2]);
  const rest = (await say(alice, { op: "read", since: page.version })).data;
  assert.deepEqual([rest.comments.length, rest.more], [1, false]);
  assert.equal(new Set([...page.comments, ...rest.comments].map(comment => comment.id)).size, replyLimit + 1);
});
