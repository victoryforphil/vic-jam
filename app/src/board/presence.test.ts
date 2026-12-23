import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { cleanName, initials, placeNames } from "./display-name.ts";
import { presenceNames, presenceTtl, readBeat, readPresence, type Beat, type Company, type Peer } from "./presence.ts";
import { pointerRest, pointerTrail } from "./pointer-trail.ts";
import { cadence, presenceLoop } from "./presence-loop.ts";

const beat = { client: crypto.randomUUID(), kind: "web", name: "Point Reyes", visible: true, editing: false, cursor: { x: 1, y: -2 }, trail: [{ x: 0, y: 0 }] };
const peer: Peer = { id: "p", kind: "desktop", name: "Joshua Tree", mine: true, visible: true, editing: false, cursor: null, trail: [], color: 1 };
const nobody: Company = { peers: [] };

test("a beat carries only a window and what it is doing", () => {
  assert.deepEqual(readBeat(beat), beat);
  assert.deepEqual(readBeat({ ...beat, cursor: null, leave: true }), { ...beat, cursor: null, leave: true });
  for (const bad of [null, [], "x", { ...beat, name: "\u200b" }, { ...beat, email: "x" }, { ...beat, mine: true }, { ...beat, identity: "x" }, { ...beat, token: "x" }, { ...beat, client: "me" },
    { ...beat, kind: "phone" }, { ...beat, visible: 1 }, { ...beat, leave: false }, { ...beat, cursor: undefined }, { ...beat, cursor: { x: 1 } },
    { ...beat, cursor: { x: 1e9, y: 0 } }, { ...beat, cursor: { x: NaN, y: 0 } },
    { ...beat, trail: undefined }, { ...beat, trail: [null] }, { ...beat, trail: Array(9).fill({ x: 0, y: 0 }) }]) assert.equal(readBeat(bad), undefined, JSON.stringify(bad));
});

test("a response keeps valid peers, and drops anything it doesn't know", () => {
  assert.deepEqual(readPresence({ revision: 3, self: { color: 0, email: "x" }, peers: [{ ...peer, email: "x" }, { ...peer, kind: "phone" }, { ...peer, color: 99 }, null] }),
    { revision: 3, comments: 0, self: { color: 0 }, peers: [peer] });
  assert.equal(readPresence({ revision: 3, comments: 7, peers: [] }).comments, 7);
  assert.throws(() => readPresence({ peers: [] }));
});

test("a response can list an MCP agent, with no window state or pointer of its own", () => {
  const agent = { ...peer, kind: "agent", name: "MCP" };
  const busy = { ...agent, visible: false, editing: true, cursor: { x: 4, y: 5 }, trail: [{ x: 1, y: 2 }] };
  for (const input of [agent, busy]) {
    assert.deepEqual(readPresence({ revision: 1, peers: [{ ...input, email: "x" }] }).peers,
      [{ ...agent, visible: true, editing: false, cursor: null, trail: [] }]);
  }
  // The same checks as for a window still apply.
  for (const bad of [{ ...agent, kind: "Agent" }, { ...agent, kind: "mcp" }, { ...agent, name: "" }, { ...agent, color: 99 }, { ...agent, cursor: undefined }]) {
    assert.deepEqual(readPresence({ revision: 1, peers: [bad] }).peers, [], JSON.stringify(bad));
  }
});

test("a beat can't claim to be an agent", () => {
  assert.equal(readBeat({ ...beat, kind: "agent" }), undefined);
  assert.equal(readBeat({ ...beat, kind: "agent", name: "MCP", leave: true }), undefined);
});

test("an agent is named apart from windows, and yours is never called you", () => {
  const names = presenceNames("web", [{ kind: "agent", mine: true, name: "MCP" }, { kind: "agent", mine: false, name: "MCP" },
    { kind: "web", mine: false, name: "MCP" }, { kind: "desktop", mine: true, name: "A" }]);
  assert.deepEqual(names.map(({ who, where }) => `${who} · ${where}`), ["You · Web", "MCP · Agent", "MCP · Agent 2", "MCP · Web", "You · Desktop"]);
});

test("windows of one account are told apart by kind, then by number, and so are two people with one name", () => {
  const names = presenceNames("web", [{ kind: "desktop", mine: true, name: "A" }, { kind: "web", mine: true, name: "A" },
    { kind: "web", mine: false, name: "A" }, { kind: "desktop", mine: false, name: "A" }, { kind: "web", mine: false, name: "A" }]);
  assert.deepEqual(names.map(({ who, where }) => `${who} · ${where}`), ["You · Web", "You · Desktop", "You · Web 2", "A · Web", "A · Desktop", "A · Web 2"]);
});

test("a name is one bounded line of visible text, and can't pose as your own window", () => {
  const cases: [unknown, string | undefined][] = [["  Mount\n Diablo ", "Mount Diablo"], ["a\u202Eb\u200b\u0007 \u200b c", "ab c"], ["e\u0301\u0302\u0303\u0304", "é\u0302\u0303"],
    ["<b>x</b>", "<b>x</b>"], ["🌲".repeat(60), "🌲".repeat(40)], ["", undefined], [" \u200b ", undefined], ["You", undefined], ["y\u200bou ", undefined], ["ME", undefined],
    ["x".repeat(500), undefined], [7, undefined], [null, undefined]];
  for (const [input, name] of cases) {
    assert.equal(cleanName(input), name, JSON.stringify(input));
    if (name) assert.equal(cleanName(name), name);
  }
  assert.ok(placeNames.every(name => cleanName(name) === name));
  assert.equal(new Set(placeNames).size, placeNames.length);
  assert.deepEqual(["Point Reyes", "Año Nuevo", "Yosemite", "Anza-Borrego", "🌲 x"].map(initials), ["PR", "AN", "Y", "AB", "🌲X"]);
});

test("the pointer's path is sampled between beats, ends where it is, and rests after a minute", () => {
  let time = 0;
  const trail = pointerTrail(() => time);
  assert.deepEqual(trail.take(), { cursor: null, trail: [] });
  for (let x = 0; x <= 50; x++) { trail.move({ x, y: 0 }); time += 10; }
  const first = trail.take();
  assert.deepEqual(first.cursor, { x: 50, y: 0 });
  assert.equal(first.trail.length, 4);
  assert.deepEqual(trail.take(), { cursor: { x: 50, y: 0 }, trail: [] });
  for (let x = 0; x <= 500; x++) { trail.move({ x, y: 0 }); time += 10; }
  assert.equal(trail.take().trail.length, 8);
  time += pointerRest + 1;
  assert.equal(trail.take().cursor, null);
  trail.move({ x: 1, y: 1 });
  trail.leave();
  assert.equal(trail.take().cursor, null);
});

test("beats speed up with company, slow down when alone, idle, hidden or failing, and stop when offline or closed", async t => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  t.after(() => mock.timers.reset());
  const sent: Beat[] = [], shown: Company[] = [];
  let answer: Company | Error = nobody, visible = true, ready = true;
  const loop = presenceLoop({ kind: "web", name: () => "Bodie", ready: () => ready, here: () => ({ visible, editing: false, cursor: null, trail: [] }), onChange: company => shown.push(company),
    send: async beat => { sent.push(beat); if (answer instanceof Error) throw answer; return answer; } });
  const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  /** Beats sent while this much time passes. */
  async function during(ms: number) {
    const before = sent.length;
    for (let passed = 0; passed < ms; passed += 500) { mock.timers.tick(500); await flush(); }
    return sent.length - before;
  }
  loop.start();
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(await during(cadence.alone * 3), 3);
  answer = { peers: [peer] };
  assert.equal(await during(cadence.alone), 1);
  assert.deepEqual(shown, [{ peers: [peer] }]);
  assert.equal(await during(10_000), 10);
  // Nobody has moved for two minutes.
  await during(120_000);
  assert.equal(await during(cadence.alone * 3), 3);
  loop.wake();
  assert.ok(await during(10_000) >= 10);
  // A peer in the background is no reason to hurry.
  answer = { peers: [{ ...peer, visible: false }] };
  await during(cadence.together);
  assert.equal(await during(cadence.alone * 3), 3);

  visible = false;
  loop.now();
  await flush();
  assert.equal(sent.at(-1)!.visible, false);
  assert.equal(await during(cadence.hidden * 2), 2);
  assert.ok(cadence.hidden < presenceTtl);

  visible = true;
  answer = new Error("down");
  loop.now();
  await flush();
  assert.notDeepEqual(shown.at(-1), nobody);
  assert.equal(await during(2000), 1);
  assert.deepEqual(shown.at(-1), nobody);
  assert.ok(await during(60_000) <= 5);

  ready = false;
  loop.now();
  assert.equal(await during(30_000), 0);
  ready = true;
  answer = { peers: [peer] };
  loop.now();
  await flush();
  const { client } = sent.at(-1)!;
  loop.stop();
  assert.deepEqual(sent.at(-1), { client, kind: "web", name: "Bodie", visible: false, editing: false, cursor: null, trail: [], leave: true });
  assert.deepEqual(shown.at(-1), nobody);
  assert.equal(await during(60_000), 0);
  loop.start();
  await flush();
  assert.notEqual(sent.at(-1)!.client, client);
  loop.stop();
});

test("a slow answer that arrives after closing is ignored", async () => {
  const shown: Company[] = [];
  let finish!: (company: Company) => void;
  const loop = presenceLoop({ kind: "web", name: () => "Bodie", ready: () => true, here: () => ({ visible: true, editing: false, cursor: null, trail: [] }), onChange: company => shown.push(company),
    send: beat => beat.leave ? Promise.resolve(nobody) : new Promise(resolve => { finish = resolve; }) });
  loop.start();
  loop.stop();
  finish({ peers: [peer] });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(shown, []);
});
