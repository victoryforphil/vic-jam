// Run from app/ after building the app and installing worker dependencies.
// Two synthetic accounts, and a stand-in desktop on the real relay allowlist, share boards on a disposable local Worker.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { desktopRequest, verifyDesktopSession } from "../src/board/desktop-request.ts";
import { startWebRuntime } from "../../worker/test/web-runtime.ts";

const shots = process.env.COMMENT_SHOTS && resolve(process.env.COMMENT_SHOTS);
const dist = resolve("dist"), types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const real = globalThis.fetch;
const shape = (id, x, y, label, extra) => ({ id, type: "box", x, y, width: 190, height: 100, label, fill: "#dbe9f6", ...extra });

let runtime, browser, people;
before(async () => {
  runtime = await startWebRuntime();
  people = { alice: await runtime.assertion("alice-synthetic"), bob: await runtime.assertion("bob-synthetic") };
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await runtime?.stop();
});

const site = (person, path, init = {}) => real(runtime.url + path, { ...init, headers: { ...init.headers, Origin: runtime.url, "Cf-Access-Jwt-Assertion": people[person] } });

async function setup(t) {
  const id = crypto.randomUUID(), room = `/api/boards/${id}`, failures = [];
  const send = async (path, method, body) => {
    const response = await site("alice", room + path, { method, body: body && JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    assert.ok(response.ok, `${method} ${path} ${response.status}`);
    return response.json();
  };
  const saved = async () => (await send("/edit", "GET")).board;
  const put = async change => {
    const board = await saved();
    await send("/edit", "PUT", { board: { ...change(board), revision: board.revision + 1 }, baseRevision: board.revision, requestId: crypto.randomUUID() });
  };
  await send("/edit", "POST", { board: { formatVersion: 1, id, title: "Synthetic relay", revision: 0, nodes: [], edges: [] } });
  await put(board => ({ ...board, nodes: [{ id: "bench", type: "section", x: -60, y: -80, width: 640, height: 300, label: "Bench" }, shape("radio", 0, 20, "Radio", { parentId: "bench" }), shape("relay", 330, 20, "Relay", { parentId: "bench" }),
    { id: "memo", type: "note", x: 0, y: 290, width: 300, height: 150, label: "", view: "document", notes: "First draft" }] }));
  t.after(() => assert.deepEqual(failures, []));

  async function open(person, { desktop = false, name, ...options } = {}) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: "light", ...options });
    t.after(() => context.close());
    const calls = [];
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => failures.push(`${person}: ${error}`));
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) {
        if (desktop) { failures.push("direct " + url.pathname); return route.abort(); }
        if (url.pathname.startsWith(room)) calls.push(`${route.request().method()} ${url.pathname.slice(room.length)}`);
        return route.continue({ headers: { ...route.request().headers(), "Cf-Access-Jwt-Assertion": people[person] } });
      }
      const file = extname(url.pathname) ? url.pathname : "/index.html";
      return route.fulfill({ body: await readFile(dist + file), contentType: types[extname(file)] ?? "application/octet-stream" });
    });
    if (name) await context.addInitScript(value => localStorage.getItem("vic-jam:display-name") ?? localStorage.setItem("vic-jam:display-name", value), name);
    const item = node => page.locator(`.shape[data-item="${node}"]`);
    const client = {
      context, page, calls, item, pins: page.locator("button.comment-pin"), card: page.locator(".comment-card"), inbox: page.locator(".comments-button"),
      list: page.getByRole("dialog", { name: "Comments", exact: true }), status: page.locator(".compact-status"),
      field: page.locator(".comment-card textarea"), canvas: page.locator(".canvas"),
      async point(node, u = 0.5, v = 0.5) { const box = await item(node).boundingBox(); return [box.x + box.width * u, box.y + box.height * v]; },
      async comment(at, text) {
        await page.keyboard.press("c");
        await page.locator(".canvas[data-commenting]").waitFor();
        await page.mouse.click(...at);
        await client.field.fill(text);
        await page.keyboard.press("Enter");
        await client.card.locator("li", { hasText: text }).waitFor();
      },
      /** The exact place of a pin is its lower left corner. */
      async tip(n = 0) { const box = await client.pins.nth(n).boundingBox(); return [box.x, box.y + box.height]; },
      async near(n, [x, y], within = 1.5) {
        for (let i = 0; ; i++) {
          const [left, bottom] = await client.tip(n);
          if (Math.hypot(left - x, bottom - y) <= within) return;
          if (i > 60) assert.fail(`pin at ${left},${bottom}, expected ${x},${y}`);
          await page.waitForTimeout(50);
        }
      },
    };
    if (!desktop) {
      await page.goto(`${runtime.url}/b/${id}`);
      await item("radio").waitFor();
      await client.canvas.focus();
    }
    return client;
  }
  return { id, open, saved, put, send };
}
const shot = async (client, name) => { if (shots) await client.page.screenshot({ path: `${shots}/${name}.png` }); };

describe("pinned conversations", { concurrency: 3 }, () => {
test("two people discuss, resolve and reopen a pin, and the drawing never changes", async t => {
  const { open, saved } = await setup(t);
  const alice = await open("alice", { name: "Point Reyes" }), bob = await open("bob", { name: "Mount Diablo" });
  await alice.page.getByRole("button", { name: /windows have this board open/ }).waitFor();
  const before = await saved();
  assert.equal(alice.calls.filter(call => call.endsWith("/comments")).length, 0, "a board without comments is never asked for them");
  assert.equal(await alice.inbox.innerText(), "");

  await alice.comment(await alice.point("radio", 0.95, 0.08), "Why two radios?\nOne is spare.");
  assert.equal(await alice.card.locator(".comment-place").innerText(), "On Radio");
  const started = Date.now();
  await bob.page.locator(".comment-pin i").waitFor();
  t.diagnostic(`comment to other person: ${Date.now() - started} ms`);
  assert.equal(await bob.inbox.getAttribute("aria-label"), "Comments, 1 open, 1 unread");
  await bob.inbox.click();
  await bob.list.getByText("Point Reyes", { exact: true }).waitFor();
  await shot(bob, "comments-inbox");
  // The list jumps to a pin outside the view and opens it.
  await bob.page.keyboard.press("Escape");
  await bob.page.mouse.move(500, 500);
  await bob.page.mouse.wheel(-1500, 0);
  await bob.inbox.click();
  await bob.list.locator("li > button").click();
  await bob.card.waitFor();
  await bob.near(0, await bob.point("radio", 0.95, 0.08));
  const [x] = await bob.tip();
  assert.ok(x > 0 && x < 1100);
  await bob.page.locator(".comment-pin i").waitFor({ state: "detached" });
  await bob.page.keyboard.type("Range test, then we keep one.");
  await bob.page.keyboard.press("Enter");
  await alice.card.getByText("Range test, then we keep one.").waitFor();
  assert.deepEqual(await alice.card.locator("li strong").allInnerTexts(), ["You", "Mount Diablo"]);
  assert.deepEqual(await bob.card.locator("li strong").allInnerTexts(), ["Point Reyes", "You"]);
  await shot(alice, "comments-thread");

  await bob.card.getByRole("button", { name: "Resolve" }).click();
  await bob.card.getByText("Resolved by You").waitFor();
  await alice.card.getByText("Resolved by Mount Diablo").waitFor();
  assert.equal(await alice.inbox.innerText(), "");
  await alice.card.getByRole("button", { name: "Reopen" }).click();
  await bob.field.waitFor();
  await bob.page.keyboard.press("Escape");
  assert.equal(await bob.canvas.evaluate(el => el === document.activeElement), true);

  // Reload keeps it all. Nothing touched the board, its revision or undo.
  await bob.page.reload();
  await bob.pins.click();
  assert.deepEqual(await bob.card.locator("li p").allInnerTexts(), ["Why two radios?\nOne is spare.", "Range test, then we keep one."]);
  assert.deepEqual(await saved(), before);
  for (const client of [alice, bob]) {
    assert.deepEqual(client.calls.filter(call => call.startsWith("PUT")), []);
    assert.equal(await client.page.getByRole("button", { name: "Undo", exact: true }).isDisabled(), true);
  }
  const texts = await Promise.all([alice, bob].map(client => client.page.evaluate(() => document.body.innerText + JSON.stringify({ ...localStorage }))));
  assert.doesNotMatch(texts.join(), /synthetic@|alice|bob|cloudflareaccess/i);
});

test("a pin stays on its item through zoom, pan, a drag, another person's move and a deletion", async t => {
  const { open } = await setup(t);
  const alice = await open("alice"), bob = await open("bob");
  await alice.comment(await alice.point("radio", 0.75, 0.25), "Mind the connector");
  await alice.page.keyboard.press("Escape");
  await alice.comment(await alice.point("bench", 0.95, 0.9), "Room for a third unit");
  assert.equal(await alice.card.locator(".comment-place").innerText(), "On Bench");
  await alice.page.keyboard.press("Escape");
  await alice.comment([1000, 150], "Title goes here");
  assert.equal(await alice.card.locator(".comment-place").innerText(), "On the board");
  await alice.page.keyboard.press("Escape");
  const onRadio = async client => client.near(0, await client.point("radio", 0.75, 0.25));
  await bob.pins.nth(2).waitFor();
  for (const [dx, dy, zoom] of [[0, -300, true], [180, 40, false], [0, 900, true]]) {
    if (zoom) await alice.page.keyboard.down("Control");
    await alice.page.mouse.move(550, 400);
    await alice.page.mouse.wheel(dx, dy);
    if (zoom) await alice.page.keyboard.up("Control");
    await onRadio(alice);
    await alice.near(1, await alice.point("bench", 0.95, 0.9));
  }
  await alice.page.keyboard.press("Shift+1");
  // During a drag, after it, and in the other window once it saves.
  const [x, y] = await alice.point("radio", 0.2, 0.8);
  await alice.page.mouse.move(x, y);
  await alice.page.mouse.down();
  await alice.page.mouse.move(x + 60, y + 50, { steps: 5 });
  await onRadio(alice);
  await alice.page.mouse.up();
  await onRadio(alice);
  await bob.page.locator(".remote-note").getByText("Updated from another session").waitFor();
  await onRadio(bob);
  // Without its item, the pin waits at that last place, here, there and after a reload.
  const place = await bob.tip(0), here = await alice.tip(0);
  await alice.page.keyboard.press("Delete");
  await alice.item("radio").waitFor({ state: "detached" });
  await alice.near(0, here);
  await bob.item("radio").waitFor({ state: "detached" });
  await bob.near(0, place);
  await bob.pins.nth(0).click();
  assert.equal(await bob.card.locator(".comment-place").innerText(), "Its item was removed");
  await shot(bob, "comments-missing");
  await bob.page.reload();
  await bob.page.locator(".comment-pin[data-lost]").waitFor();
  const [left, top] = await bob.tip(0), relay = await bob.point("relay", 0, 0), was = await alice.point("relay", 0, 0), mine = await alice.tip(0);
  const zooms = await Promise.all([alice, bob].map(client => client.item("relay").evaluate(el => el.getBoundingClientRect().width / 190)));
  assert.ok(Math.abs((left - relay[0]) / zooms[1] - (mine[0] - was[0]) / zooms[0]) < 2, "same board position after a reload");
  assert.ok(Math.abs((top - relay[1]) / zooms[1] - (mine[1] - was[1]) / zooms[0]) < 2);
  // Undo brings the item back, and the pin with it.
  await alice.page.keyboard.press("ControlOrMeta+z");
  await alice.item("radio").waitFor();
  await onRadio(alice);
});

test("typing, drawing, saves and export are left alone", async t => {
  const { open, put, saved } = await setup(t);
  const { page, ...a } = await open("alice");
  // C is only a letter in a label, a title and the BlockNote editor.
  await page.mouse.dblclick(...await a.point("relay"));
  await page.getByRole("textbox", { name: "Edit label" }).waitFor();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("cc");
  await page.keyboard.press("Enter");
  await a.item("relay").getByText("cc", { exact: true }).waitFor();
  await page.getByRole("textbox", { name: "Board title" }).fill("");
  await page.keyboard.type("cc");
  await page.keyboard.press("Enter");
  await page.mouse.click(...await a.point("memo"));
  await page.keyboard.press("Enter");
  const text = page.locator(".notes-blocks [contenteditable=true]").first();
  await text.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" cc");
  assert.equal(await text.innerText(), "First draft cc");
  assert.equal(await page.locator("[data-commenting]").count(), 0);
  await page.getByRole("button", { name: "Close notes" }).first().click();
  await a.canvas.focus();

  // Escape and a second C cancel. Closing a card keeps its words for the next one.
  for (const key of ["Escape", "c"]) {
    await page.keyboard.press("c");
    await page.locator("[data-commenting]").waitFor();
    await page.keyboard.press(key);
    await page.locator("[data-commenting]").waitFor({ state: "detached" });
  }
  await page.keyboard.press("c");
  await page.mouse.click(...await a.point("radio", 0.5, 0.5));
  await page.keyboard.type("Half a thought");
  await page.keyboard.press("Escape");
  await a.card.waitFor({ state: "detached" });
  await page.keyboard.press("c");
  await page.mouse.click(...await a.point("radio", 0.5, 0.5));
  assert.equal(await a.field.inputValue(), "Half a thought");

  // Writing a comment holds back nobody's save.
  await a.status.getByText("Saved to cloud").waitFor();
  await put(board => ({ ...board, nodes: board.nodes.map(node => node.id === "relay" ? { ...node, label: "Relay east" } : node) }));
  await a.item("relay").getByText("Relay east").waitFor();
  assert.equal(await a.field.inputValue(), "Half a thought");
  await page.keyboard.press("Enter");
  await a.pins.waitFor();
  await page.keyboard.press("Escape");

  // From the keyboard: C, then Enter, pins to the selected item. The pin takes focus back.
  await a.item("relay").focus();
  await page.keyboard.press("c");
  await page.keyboard.press("Enter");
  await page.keyboard.type("By keyboard");
  await page.keyboard.press("Enter");
  await a.card.locator("li", { hasText: "By keyboard" }).waitFor();
  assert.equal(await a.card.locator(".comment-place").innerText(), "On Relay east");
  await page.keyboard.press("Escape");
  await a.pins.nth(1).focus();
  await page.keyboard.press("Enter");
  await a.field.waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.matches(".comment-pin"));

  // With a drawing tool, a press goes through a pin to the board.
  await a.canvas.focus();
  const [x, y] = await a.tip(0), boxes = await page.locator(".shape.box").count();
  await page.keyboard.press("r");
  await page.mouse.click(x + 14, y - 14);
  await page.waitForFunction(n => document.querySelectorAll(".shape.box").length === n + 1, boxes);
  assert.equal(await a.card.count(), 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+z");

  // A section's picture and the saved document hold no trace of a comment.
  await a.item("bench").locator(".caption").click({ button: "right" });
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save as SVG" }).click();
  await page.getByRole("button", { name: "Save as SVG", exact: true }).click();
  const svg = await readFile(await (await download).path(), "utf8");
  assert.match(svg, /Relay east/);
  assert.doesNotMatch(svg + JSON.stringify(await saved()), /Half a thought|By keyboard|comment/i);
});

test("a comment failure keeps the words and never touches saving, and a lost answer posts once", async t => {
  const { open, send, saved } = await setup(t);
  const { page, ...a } = await open("alice");
  let mode = "down";
  await page.route("**/comments", async route => {
    if (mode === "down") return route.abort();
    if (mode === "lost") { await route.fetch({ headers: { ...route.request().headers(), "Cf-Access-Jwt-Assertion": people.alice } }); return route.abort(); }
    return route.fallback();
  });
  await page.keyboard.press("c");
  await page.mouse.click(...await a.point("radio", 0.95, 0.08));
  await page.keyboard.type("Keep me");
  await page.keyboard.press("Enter");
  await a.card.getByRole("alert").getByText("Couldn’t send").waitFor();
  assert.equal(await a.field.inputValue(), "Keep me");
  await page.waitForTimeout(300);
  await shot({ page }, "comments-failed");
  await page.keyboard.press("Escape");
  // The drawing still saves, and other windows are still seen.
  const [x, y] = await a.point("relay");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 60, { steps: 4 });
  await page.mouse.up();
  await a.status.getByText("Saved to cloud").waitFor();
  await page.waitForTimeout(900);
  assert.notEqual((await saved()).nodes.find(node => node.id === "relay").y, 20);
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await page.mouse.click(...await a.point("radio", 0.95, 0.08));
  mode = "lost";
  await page.keyboard.press("Enter");
  await a.card.getByRole("alert").waitFor();
  mode = "up";
  await page.keyboard.press("Enter");
  await a.card.locator("li", { hasText: "Keep me" }).waitFor();
  const { comments, threads } = await send("/comments", "POST", { op: "read", since: 0 });
  assert.deepEqual([threads.length, comments.map(comment => comment.body)], [1, ["Keep me"]]);
});

test("a finger places a comment when it lifts, and a pinch places none", async t => {
  const { open } = await setup(t);
  const { page, context, canvas, card, field, point } = await open("alice", { hasTouch: true });
  const cdp = await context.newCDPSession(page);
  const touch = (type, ...points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const zoom = () => page.locator(".world").evaluate(el => new DOMMatrix(el.style.transform).a);
  await page.keyboard.press("c");
  await page.locator(".canvas[data-commenting]").waitFor();
  const [x, y] = await point("radio"), from = await zoom();
  await touch("touchStart", [x, y]);
  await touch("touchStart", [x, y], [x + 100, y]);
  await touch("touchMove", [x, y], [x + 150, y]);
  await touch("touchEnd");
  await page.waitForFunction(old => new DOMMatrix(document.querySelector(".world").style.transform).a > old * 1.4, from);
  assert.equal(await card.count(), 0);
  assert.equal(await canvas.getAttribute("data-commenting"), "");
  await page.touchscreen.tap(...await point("radio"));
  await field.fill("By touch");
  await page.keyboard.press("Enter");
  await card.locator("li", { hasText: "By touch" }).waitFor();
  assert.equal(await card.locator(".comment-place").innerText(), "On Radio");
});

test("a paired desktop joins through the allowed route, and dark and narrow windows stay readable", async t => {
  const { id, open } = await setup(t);
  const bob = await open("bob", { name: "Mount Diablo" });
  await bob.comment(await bob.point("radio", 0.95, 0.08), "Seen from the desktop?");
  const desktop = await open("alice", { desktop: true, name: "Point Reyes", colorScheme: "dark", viewport: { width: 1100, height: 760 } });
  // The paired browser page: its own sign-in, and the real list of routes a desktop may use.
  const life = new AbortController(), asked = [];
  t.mock.method(globalThis, "fetch", (input, init) => typeof input === "string" && input.startsWith("/") ? site("alice", input, init) : real(input, init));
  let status = "", account;
  await desktop.context.exposeFunction("syntheticNative", async (command, args) => {
    try {
      if (command === "sharing_status") return { value: status };
      if (command === "start_sharing") { account = await verifyDesktopSession(life.signal); status = "https://jam.victoryfor.dev"; return { value: "49152-0123456789ab" }; }
      if (command !== "sharing_request") return { value: null };
      asked.push(JSON.parse(args.body).path.replace(id, "id"));
      return { value: await desktopRequest(args.body, life.signal, account) };
    } catch (error) { return { error: String(error) }; }
  });
  await desktop.context.addInitScript(() => {
    globalThis.isTauri = true;
    window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
      const { value, error } = await window.syntheticNative(command, args instanceof ArrayBuffer ? {} : args);
      if (error) throw error;
      return value;
    } };
  });
  await site("alice", "/api/library/entries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  const { page } = desktop;
  await page.goto(runtime.url + "/");
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name: "My documents", exact: true }).click();
  const documents = page.getByRole("dialog", { name: "My documents" });
  await documents.getByRole("button", { name: /^Sign in/ }).click();
  await page.locator(`[data-doc="${id}"] .doc-open`).click();
  await desktop.pins.click();
  await desktop.field.fill("Yes, and this is the reply.");
  await page.keyboard.press("Enter");
  await bob.card.getByText("Yes, and this is the reply.").waitFor();
  assert.deepEqual(await bob.card.locator("li strong").allInnerTexts(), ["You", "Point Reyes"]);
  assert.ok(asked.includes("/api/boards/id/comments"));
  await shot(desktop, "comments-dark");

  // Phone width: the card sits at the bottom, clear of its pin, and nothing leaves the window.
  await bob.page.keyboard.press("Escape");
  await bob.page.setViewportSize({ width: 390, height: 760 });
  await bob.page.keyboard.press("Shift+1");
  await bob.inbox.click();
  const list = await bob.list.boundingBox();
  assert.ok(list.x >= 0 && list.x + list.width <= 390);
  await bob.list.locator("li > button").click();
  await bob.card.waitFor();
  const card = await bob.card.boundingBox(), [, y] = await bob.tip();
  assert.ok(card.x >= 0 && card.x + card.width <= 390 && card.y + card.height <= 760 && y <= card.y, JSON.stringify([card, y]));
  const bar = await bob.page.locator(".filebar").evaluate(el => [el.scrollWidth, el.clientWidth]);
  assert.ok(bar[0] <= bar[1], `title bar fits: ${bar}`);
  await shot(bob, "comments-narrow");
});
});
