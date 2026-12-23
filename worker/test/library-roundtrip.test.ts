import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { libraryController, type Recent } from "../../app/src/board/library-controller.ts";
import { libraryService } from "../../app/src/board/library-client.ts";
import { createBoard } from "../../app/src/board/model.ts";
import { startWebRuntime } from "./web-runtime.ts";

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key) };
};

// A "browser profile": its own empty storage and an Access cookie carried as the verified assertion header.
function browser(runtime: Awaited<ReturnType<typeof startWebRuntime>>, assertion: () => Promise<string>, recents: Recent[] = []) {
  const storage = memory();
  const fetcher: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", runtime.url);
    headers.set("Cf-Access-Jwt-Assertion", await assertion());
    return fetch(String(url), { ...init, headers, redirect: "manual", signal: undefined });
  };
  const service = libraryService(runtime.url, fetcher);
  const controller = libraryController({ service, storage, origin: runtime.url, browserRecents: () => recents, clearBrowserRecents: () => {} });
  return { storage, service, controller,
    async create(title: string) { // what WebBoard does after an acknowledged create
      const board = createBoard(title);
      const response = await fetcher(`${runtime.url}/api/boards/${board.id}/edit`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ board }) });
      assert.equal(response.status, 201);
      await service.open(board.id);
      return board;
    } };
}

test("synthetic round trip: create on one clean browser, find, search, rename and remove on another, same subject", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const sign = (subject: string) => () => runtime.assertion(subject);
  const desktop = browser(runtime, sign("alice-synthetic"));
  const laptop = browser(runtime, sign("alice-synthetic")); // fresh storage, no copied URL
  const stranger = browser(runtime, sign("bob-synthetic"));

  const heron = await desktop.create("Heron migration");
  const kelp = await desktop.create("Kelp survey");
  await laptop.controller.load();
  await wait(50);
  const found = laptop.controller.state();
  assert.equal(found.phase, "ready");
  assert.deepEqual(found.rows.map(row => row.id), [kelp.id, heron.id]);
  assert.ok(found.rows.every(row => row.editedAt && row.openedAt));
  assert.equal(found.recents.state, "none"); // nothing in this browser's old recents to attribute

  await laptop.controller.load({ query: "HERON" });
  assert.deepEqual(laptop.controller.state().rows.map(row => row.id), [heron.id]);
  await laptop.controller.load({ query: "", sort: "title" });
  assert.deepEqual(laptop.controller.state().rows.map(row => row.title), ["Heron migration", "Kelp survey"]);

  // Rename on the laptop is visible in the board and on the other machine.
  assert.equal(await laptop.controller.rename(heron.id, "Heron migration 2027"), true);
  await desktop.controller.load();
  assert.deepEqual(desktop.controller.state().rows.map(row => row.title).sort(), ["Heron migration 2027", "Kelp survey"]);
  const live = await fetch(`${runtime.url}/api/boards/${heron.id}/edit`, { headers: { "Cf-Access-Jwt-Assertion": await runtime.assertion("alice-synthetic") } });
  assert.equal(((await live.json()) as any).board.title, "Heron migration 2027");

  // Remove on the desktop, Undo, then remove again: the laptop follows, and the board and a stranger are untouched.
  await desktop.controller.remove(kelp.id);
  await laptop.controller.load();
  assert.deepEqual(laptop.controller.state().rows.map(row => row.id), [heron.id]);
  assert.equal((await fetch(`${runtime.url}/api/boards/${kelp.id}/edit`, { headers: { "Cf-Access-Jwt-Assertion": await runtime.assertion("alice-synthetic") } })).status, 200);
  await desktop.controller.undo();
  await laptop.controller.load();
  assert.equal(laptop.controller.state().rows.length, 2);
  await stranger.controller.load();
  assert.equal(stranger.controller.state().phase, "ready");
  assert.deepEqual(stranger.controller.state().rows, []);
  assert.notEqual(stranger.controller.state().libraryId, laptop.controller.state().libraryId);
});

test("synthetic round trip: expired identity shows Sign in again and no list; old recents import is explicit", { timeout: 60_000 }, async t => {
  const runtime = await startWebRuntime();
  t.after(runtime.stop);
  const owner = browser(runtime, () => runtime.assertion("alice-synthetic"));
  const one = await owner.create("Old recent one");
  const two = await owner.create("Old recent two");
  const privateBoard = createBoard("Private owner board");
  await fetch(`${runtime.url}/api/boards/${privateBoard.id}`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + "a".repeat(64), "Cf-Access-Jwt-Assertion": await runtime.assertion("alice-synthetic") },
    body: JSON.stringify({ board: privateBoard }) });

  const recents = [{ id: one.id, title: "Old recent one" }, { id: two.id, title: "Old recent two" }, { id: privateBoard.id, title: "Private owner board" }];
  const fresh = browser(runtime, () => runtime.assertion("bob-synthetic"), recents);
  await fresh.controller.load();
  assert.deepEqual(fresh.controller.state().recents, { state: "unclaimed", count: 3 });
  assert.deepEqual(fresh.controller.state().rows, []); // nothing was added by loading
  await fresh.controller.importRecents();
  assert.deepEqual(fresh.controller.state().rows.map(row => row.id).sort(), [one.id, two.id].sort());
  assert.match(fresh.controller.state().notice!.text, /2 added.*1 skipped/);

  let session = () => runtime.assertion("bob-synthetic", undefined, { expires: Math.floor(Date.now() / 1000) - 60 });
  const expired = browser(runtime, () => session());
  await expired.controller.load();
  assert.equal(expired.controller.state().phase, "signin");
  assert.deepEqual(expired.controller.state().rows, []);
  assert.equal(JSON.stringify(expired.controller.state()).includes("Old recent"), false);
  // Signing back in and retrying recovers.
  session = () => runtime.assertion("bob-synthetic");
  await expired.controller.load();
  assert.equal(expired.controller.state().phase, "ready");
  assert.equal(expired.controller.state().rows.length, 2);
});
