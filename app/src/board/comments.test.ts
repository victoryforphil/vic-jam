import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { commentStore, seenStorage } from "./comment-store.ts";
import { anchorTo, authorNames, bodyLimit, cleanBody, placeOf, readCommentRequest, readDelta, type Comment, type CommentRequest, type Delta, type Thread } from "./comments.ts";

const settle = () => new Promise(resolve => setImmediate(resolve));
const [thread, id] = [crypto.randomUUID(), crypto.randomUUID()];
const start = { op: "start", since: 0, thread, id, name: "Point Reyes", body: "Why two radios?", at: { x: 5, y: 6 }, target: "radio", spot: { x: 0.5, y: 1 } };

test("a request carries one known step, and nothing that could pose as an account, a time or a place off the board", () => {
  assert.deepEqual(readCommentRequest(start), start);
  assert.deepEqual(readCommentRequest({ op: "read", since: 4 }), { op: "read", since: 4 });
  assert.deepEqual(readCommentRequest({ op: "resolve", since: 0, thread, name: " A\n" }), { op: "resolve", since: 0, thread, name: "A" });
  const { at, target, spot, ...rest } = start;
  assert.deepEqual(readCommentRequest({ ...rest, at }), { ...rest, at });
  for (const bad of [null, [], { op: "delete", since: 0, thread, name: "A" }, { op: "toString", since: 0 }, { op: "read" }, { op: "read", since: -1 }, { op: "read", since: 0, thread },
    { ...start, email: "x" }, { ...start, author: 1 }, { ...start, mine: true }, { ...start, time: 1 }, { ...start, identity: "x" }, { ...start, name: "\u200b" }, { ...start, body: " \n " },
    { ...start, thread: "t" }, { ...start, id: 7 }, { ...start, at: { x: 1e9, y: 0 } }, { ...start, at: undefined }, { ...start, spot: undefined }, { ...start, spot: { x: 2, y: 0 } },
    { ...start, target: undefined }, { ...start, target: "x".repeat(201) }, { ...start, op: "reply" }]) assert.equal(readCommentRequest(bad), undefined, JSON.stringify(bad));
});

test("a comment keeps its lines and emoji, and loses controls and text-direction tricks", () => {
  const cases: [unknown, string | undefined][] = [["  a\r\nb\n\n\n\nc ", "a\nb\n\nc"], ["x\u202Ey\u0007z", "xyz"], ["👩‍🚀 ok", "👩‍🚀 ok"], ["<b>x</b>", "<b>x</b>"],
    ["🌲".repeat(bodyLimit), "🌲".repeat(bodyLimit)], ["a".repeat(bodyLimit + 1), undefined], ["\u200b", undefined], ["", undefined], [3, undefined]];
  for (const [input, body] of cases) assert.equal(cleanBody(input), body);
});

test("a pin follows its item through moves and resizes, and stays at its last place without it", () => {
  const box = { id: "radio", x: 100, y: 200, width: 200, height: 100 };
  const pin = anchorTo({ x: 250, y: 225 }, box);
  assert.deepEqual(pin, { at: { x: 250, y: 225 }, target: "radio", spot: { x: 0.75, y: 0.25 } });
  const on = (...nodes: typeof box[]) => placeOf(pin, new Map(nodes.map(node => [node.id, node])));
  assert.deepEqual(on(box), { point: { x: 250, y: 225 }, lost: false });
  assert.deepEqual(on({ ...box, x: -100, y: 0 }), { point: { x: 50, y: 25 }, lost: false });
  assert.deepEqual(on({ ...box, width: 400, height: 200 }), { point: { x: 400, y: 250 }, lost: false });
  assert.deepEqual(on(), { point: { x: 250, y: 225 }, lost: true });
  // A press just outside the edge still lands on the item. An empty place belongs to the board.
  assert.deepEqual(anchorTo({ x: 99, y: 301 }, box).spot, { x: 0, y: 1 });
  assert.deepEqual(placeOf(anchorTo({ x: 1.26, y: 2 }), new Map()), { point: { x: 1.3, y: 2 }, lost: false });
});

test("two people with one name are told apart, and only the viewer is You", () => {
  const people = [{ name: "Bodie", author: 4, mine: false }, { name: "Bodie", author: 2, mine: false }, { name: "Bodie", author: 1, mine: true }];
  assert.deepEqual(people.map(authorNames(people)), ["Bodie (2)", "Bodie", "You"]);
});

test("a response keeps what it knows and drops the rest", () => {
  const row = { id, thread, body: "Hi", author: 1, name: "Bodie", mine: false, time: 5 };
  const delta = readDelta({ version: 2, threads: [{ id: thread, version: 2, at: { x: 0, y: 0 }, email: "x", resolved: { author: 1, name: "Bodie", mine: true, time: 9 } }, { id: thread }],
    comments: [{ ...row, email: "x" }, { ...row, body: "" }, null] });
  assert.deepEqual(delta, { version: 2, more: false, threads: [{ id: thread, version: 2, at: { x: 0, y: 0 }, resolved: { author: 1, name: "Bodie", mine: true, time: 9 } }], comments: [row] });
  assert.throws(() => readDelta({ threads: [], comments: [] }));
});

const say = (version: number, mine = false, of = thread): { thread: Thread; comment: Comment } => ({ thread: { id: of, version, at: { x: 0, y: 0 } },
  comment: { id: crypto.randomUUID(), thread: of, body: `Line ${version}`, author: mine ? 1 : 2, name: "Bodie", mine, time: version } });
const delta = (version: number, ...items: ReturnType<typeof say>[]): Delta => ({ version, more: false, threads: items.map(item => item.thread), comments: items.map(item => item.comment) });
function setup(answer: (request: CommentRequest) => Delta | Promise<Delta>, stored: Record<string, number> = {}) {
  const sent: CommentRequest[] = [];
  const box = { seen: stored };
  const store = commentStore({ seen: { read: () => box.seen, write: seen => { box.seen = seen; } }, send: async request => { sent.push(request); return answer(request); } });
  return { store, sent, box };
}

test("a board without comments, or without new ones, causes no request; a newer version causes one small read", async () => {
  const first = say(1), second = say(2);
  const { store, sent } = setup(({ since }) => since ? delta(2, second) : delta(1, first));
  store.noticed(0);
  assert.equal(sent.length, 0);
  store.noticed(1);
  store.noticed(1);
  await settle();
  store.noticed(1);
  assert.deepEqual(sent, [{ op: "read", since: 0 }]);
  store.noticed(2);
  await settle();
  assert.deepEqual(sent[1], { op: "read", since: 1 });
  assert.deepEqual(store.snapshot().conversations.map(item => item.comments.map(comment => comment.body)), [["Line 1", "Line 2"]]);
  assert.deepEqual([...store.snapshot().unread], [thread]);
  store.see(thread);
  assert.equal(store.snapshot().unread.size, 0);
});

test("pages, repeats and late answers add up to one ordered conversation with its newest state", async () => {
  const [a, b, c] = [say(1), say(2), say(3, true)];
  const { store, sent } = setup(({ since }) => since === 0 ? { ...delta(1, { ...a, thread: { ...a.thread, version: 3 } }), more: true } : delta(3, b, c));
  store.noticed(3);
  await settle();
  assert.deepEqual(sent.map(({ since }) => since), [0, 1]);
  const [conversation] = store.snapshot().conversations;
  assert.equal(conversation.version, 3);
  assert.deepEqual(conversation.comments.map(({ time }) => time), [1, 2, 3]);
});

test("a failed read backs off, and a failed step throws with nothing added so the same IDs can be sent again", async t => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  t.after(() => mock.timers.reset());
  let down = true;
  const mine = say(1, true);
  const { store, sent } = setup(() => { if (down) throw new Error("down"); return delta(1, mine); });
  store.noticed(1);
  await settle();
  assert.equal(store.snapshot().failed, true);
  store.noticed(1);
  await settle();
  assert.equal(sent.length, 1);
  await assert.rejects(store.change({ op: "reply", thread, id, name: "Bodie", body: "Hi" }));
  assert.equal(store.snapshot().conversations.length, 0);
  down = false;
  mock.timers.tick(2001);
  store.noticed(1);
  await settle();
  assert.equal(store.snapshot().failed, false);
  // Your own words are never unread, here or in your other window.
  assert.deepEqual([store.snapshot().conversations.length, store.snapshot().unread.size], [1, 0]);
});

test("what was seen is kept per board, without any text, and survives broken storage", () => {
  const items = new Map<string, string>();
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); } };
  seenStorage("a", storage).write({ [thread]: 2 });
  seenStorage("b", storage).write({ [id]: 1 });
  assert.deepEqual(seenStorage("a", storage).read(), { [thread]: 2 });
  items.set("vic-jam:comments-seen:v1", "{");
  assert.deepEqual(seenStorage("a", storage).read(), {});
});
