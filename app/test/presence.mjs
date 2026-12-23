// Run from app/ after building the app and installing worker dependencies.
// Two isolated browser profiles share one synthetic cloud board on a disposable local Worker.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { placeNames } from "../src/board/display-name.ts";
import { start } from "../../worker/test/runtime.ts";

const shots = process.env.PRESENCE_SHOTS && resolve(process.env.PRESENCE_SHOTS);
process.chdir("../worker");
const shape = (id, x, label, extra) => ({ id, type: "box", x, y: 0, width: 190, height: 100, label, fill: "#dbe9f6", ...extra });

let dir, server, browser;
before(async () => {
  await mkdir(".wrangler", { recursive: true });
  dir = await mkdtemp(resolve(".wrangler/presence-"));
  server = await start(dir);
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.stop();
  if (dir) await rm(dir, { recursive: true, force: true });
});

/** A new synthetic board, a way to save to it from outside, and windows that open it. */
async function setup(t) {
  const id = crypto.randomUUID(), room = `${server.url}/api/boards/${id}`, failures = [];
  const send = async (path, method, body) => {
    const response = await fetch(room + path, { method, body: body && JSON.stringify(body), headers: { Origin: server.url, "Content-Type": "application/json" } });
    assert.ok(response.ok, `${method} ${path} ${response.status}`);
    return response.json();
  };
  const saved = async () => (await send("/edit", "GET")).board;
  const put = async change => {
    const board = await saved();
    await send("/edit", "PUT", { board: { ...change(board), revision: board.revision + 1 }, baseRevision: board.revision, requestId: crypto.randomUUID() });
  };
  await send("/edit", "POST", { board: { formatVersion: 1, id, title: "Synthetic relay", revision: 0, nodes: [], edges: [] } });
  await put(board => ({ ...board, nodes: [shape("radio", 0, "Radio"), shape("relay", 300, "Relay"),
    { id: "memo", type: "note", x: 0, y: 200, width: 300, height: 160, label: "", view: "document", notes: "First draft" }] }));
  t.after(() => assert.deepEqual(failures, []));

  async function open(name) {
    const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, colorScheme: "light" });
    t.after(() => context.close());
    const page = await context.newPage(), calls = [];
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => failures.push(`${name}: ${error}`));
    page.on("request", request => { if (request.url().startsWith(room)) calls.push(`${request.method()} ${request.url().slice(room.length)}`); });
    await page.goto(`${server.url}/b/${id}`);
    const item = node => page.locator(`.shape[data-item="${node}"]`);
    await item("radio").waitFor();
    const center = async node => { const box = await item(node).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    return { context, page, calls, item, center, status: page.locator(".compact-status"), list: page.getByRole("button", { name: /windows have this board open/ }), note: page.locator(".remote-note"),
      undo: page.getByRole("button", { name: "Undo", exact: true }),
      async drag(node, dx, dy, { hold = false } = {}) {
        const [x, y] = await center(node);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 6 });
        if (!hold) await page.mouse.up();
      },
      async rename(node, text) {
        await page.mouse.dblclick(...await center(node));
        await page.getByRole("textbox", { name: "Edit label" }).waitFor();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type(text);
      } };
  }
  return { open, saved, put, send, a: await open("A") };
}
const shot = async (client, name) => { if (shots) await client.page.screenshot({ path: `${shots}/${name}.png` }); };

describe("two windows of one account", { concurrency: 4 }, () => {
test("see each other, follow each other's saves, and keep a drag in progress", async t => {
  const { open, a } = await setup(t);
  const at = client => client.item("relay").evaluate(el => el.style.transform + el.style.left);
  // Alone, nothing is shown.
  await a.page.waitForTimeout(500);
  assert.equal(await a.list.count(), 0);
  const b = await open("B");
  for (const client of [a, b]) {
    await client.list.click();
    const people = client.page.getByRole("dialog", { name: "Who is here" });
    assert.deepEqual(await people.locator("strong").allInnerTexts(), ["You · Web", "You · Web 2"]);
    await client.page.keyboard.press("Escape");
  }
  await a.page.mouse.move(...await a.center("relay"));
  const pointer = b.page.locator(".peer-cursor svg");
  await pointer.waitFor();
  await b.page.waitForFunction(() => {
    const cursor = document.querySelector(".peer-cursor").getBoundingClientRect(), box = document.querySelector('[data-item="relay"]').getBoundingClientRect();
    return cursor.x > box.x && cursor.x < box.right && cursor.y > box.y && cursor.y < box.bottom;
  });

  // The pointer never takes a press, and one outside the view waits on the edge.
  assert.equal(await b.page.evaluate(() => {
    const { x, y } = document.querySelector(".peer-cursor").getBoundingClientRect();
    return !!document.elementFromPoint(x + 1, y + 1).closest(".peer-cursor");
  }), false);
  await b.page.mouse.move(550, 350);
  await b.page.mouse.wheel(-900, 0);
  await b.page.locator(".peer-edge").waitFor();
  await b.list.click();
  await b.page.getByRole("button", { name: "Go to the pointer of You · Web 2" }).click();
  await b.page.locator(".peer-edge").waitFor({ state: "detached" });

  // A save appears in the idle window by itself, and undo there starts over.
  await b.drag("radio", 0, 60);
  await b.status.getByText("Saved to cloud").waitFor();
  assert.equal(await b.undo.isEnabled(), true);
  await a.note.getByText("Updated from another session").waitFor();
  const reads = b.calls.filter(call => call === "GET /edit").length, before = Date.now();
  await a.rename("relay", "Relay north");
  await a.page.keyboard.press("Enter");
  await b.item("relay").getByText("Relay north").waitFor();
  t.diagnostic(`edit to other window: ${Date.now() - before} ms`);
  assert.equal(await b.undo.isDisabled(), true);
  assert.equal(b.calls.filter(call => call === "GET /edit").length, reads + 1);
  await shot(b, "presence");

  // A held drag keeps its shape. The newer version shows when the drag ends without a change.
  await b.drag("relay", 40, 90, { hold: true });
  const held = await at(b);
  await a.rename("radio", "Radio east");
  await a.page.keyboard.press("Enter");
  await b.note.getByText("shows when you finish").waitFor();
  assert.equal(await at(b), held);
  assert.equal(await b.item("radio").getByText("Radio east").count(), 0);
  await a.list.click();
  await a.page.getByRole("dialog", { name: "Who is here" }).getByText("Editing").waitFor();
  await a.page.keyboard.press("Escape");
  await b.page.evaluate(() => window.dispatchEvent(new Event("blur"))); // Leaving the window drops a drag.
  await b.page.mouse.up();
  await b.item("radio").getByText("Radio east").waitFor();
});

test("keep a note's undo from bringing back text another window replaced", async t => {
  const { a: b, put, saved } = await setup(t);
  // Another window rewrites a note. Undo in this window's note editor can't bring the old text back.
  await b.page.mouse.click(...await b.center("memo"));
  await b.page.keyboard.press("Enter");
  const text = b.page.locator(".notes-blocks [contenteditable=true]").first();
  await text.click();
  await b.page.keyboard.press("End");
  await b.page.keyboard.type(" by B");
  const footer = b.page.locator(".notes footer");
  await footer.getByText("Saved to cloud").waitFor();
  await put(board => ({ ...board, nodes: board.nodes.map(node => node.id === "memo" ? { ...node, notes: "Rewritten elsewhere" } : node) }));
  await b.note.getByText("shows when you finish").waitFor();
  assert.equal(await text.innerText(), "First draft by B");
  await b.page.locator(".canvas").focus();
  await text.getByText("Rewritten elsewhere").waitFor();
  await text.click();
  await b.page.keyboard.press("ControlOrMeta+z");
  await b.page.waitForTimeout(1200);
  assert.equal((await saved()).nodes.find(node => node.id === "memo").notes, "Rewritten elsewhere");
});

test("refuse the later of two edits made at once and keep both versions", async t => {
  const { open, a, saved } = await setup(t);
  const b = await open("B");
  await b.list.waitFor();
  // Both edit at once. The later save is refused, and both versions survive.
  await b.rename("relay", "Mine from B");
  await a.rename("relay", "Relay south");
  await a.page.keyboard.press("Enter");
  await b.note.getByText("shows when you finish").waitFor();
  assert.equal(await b.page.getByRole("textbox", { name: "Edit label" }).innerText(), "Mine from B");
  await b.page.keyboard.press("Enter");
  const warning = b.page.getByRole("region", { name: "Cloud save recovery" });
  await warning.getByText("Another session saved a newer version first").waitFor();
  assert.equal((await saved()).nodes.find(node => node.id === "relay").label, "Relay south");
  assert.equal(await b.item("relay").innerText(), "Mine from B");
  await b.page.waitForTimeout(1500);
  assert.equal(await b.item("relay").innerText(), "Mine from B");
  await shot(b, "presence-conflict");
  await warning.getByRole("button", { name: "Open cloud version" }).click();
  await b.item("relay").getByText("Relay south").waitFor();
  const kept = await b.page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("vic-jam:web-outbox:")).map(([, value]) => JSON.parse(value)));
  assert.deepEqual(kept.map(entry => [entry.conflict, entry.board.nodes.find(node => node.id === "relay").label]), [[true, "Mine from B"]]);
});

test("show other people by a name they choose, beside their device, and never as you", async t => {
  const { a, send } = await setup(t);
  const other = (name, kind) => ({ client: crypto.randomUUID(), kind, name, visible: true, editing: false, cursor: { x: 250, y: 160 }, trail: [] });
  // The local Worker has one identity, so these answers stand in for another account.
  await a.page.route("**/presence", async route => {
    const response = await route.fetch(), body = await response.json();
    await route.fulfill({ response, json: { ...body, peers: body.peers.map(peer => ({ ...peer, mine: peer.name === "Mine" })) } });
  });
  const markup = "<img src=x onerror=alert(1)>";
  for (const beat of [other("Mount Diablo", "web"), other("Mount Diablo", "desktop"), other("Mine", "desktop"), other(markup, "web")]) await send("/presence", "POST", beat);
  await a.list.locator(".more").waitFor();
  await a.list.click();
  const people = a.page.getByRole("dialog", { name: "Who is here" });
  assert.deepEqual(await people.locator("strong").allInnerTexts(), ["You · Web", "Mount Diablo · Web", "Mount Diablo · Desktop", "You · Desktop", `${markup} · Web`]);
  assert.equal(await a.list.locator(".more").innerText(), "+1");
  assert.equal(await people.locator("img").count(), 0);

  // Your own name starts as a California place, and a new one is sent and kept.
  const field = people.getByLabel("Your name"), first = await field.inputValue();
  assert.ok(placeNames.includes(first), first);
  await field.fill("   ");
  await field.press("Enter");
  assert.equal(await field.inputValue(), first);
  await field.fill("Ridge Walker");
  const sent = a.page.waitForRequest(request => request.url().endsWith("/presence") && request.postDataJSON().name === "Ridge Walker");
  await field.press("Enter");
  await sent;
  await shot(a, "presence-people");
  await a.page.setViewportSize({ width: 390, height: 760 });
  await a.page.keyboard.press("Escape");
  await shot(a, "presence-narrow");
  await a.page.reload();
  await a.list.click();
  assert.equal(await field.inputValue(), "Ridge Walker");
});

test("list MCP agents apart from people, without a pointer, on wide and phone screens in both themes", async t => {
  const { a, send } = await setup(t);
  // Synthetic answers stand in for the Worker listing agents. One sends a pointer, which must never be drawn.
  const agent = (id, mine) => ({ id, kind: "agent", name: "MCP", mine, color: mine ? 5 : 6, visible: true, editing: false, cursor: { x: 250, y: 160 }, trail: [] });
  let agents = [agent("mine", true)];
  await a.page.route("**/presence", async route => {
    const response = await route.fetch(), body = await response.json();
    await route.fulfill({ response, json: { ...body, peers: [...body.peers.map(peer => ({ ...peer, mine: false })), ...agents] } });
  });
  const people = a.page.getByRole("dialog", { name: "Who is here" }), chip = a.page.locator(".presence-agents");
  const button = a.page.locator("button.presence");
  await chip.getByText("MCP", { exact: true }).waitFor();
  assert.equal(await button.getAttribute("aria-label"), "1 window open, 1 MCP agent active recently");
  await button.click();
  assert.deepEqual(await people.locator("strong").allInnerTexts(), ["You · Web", "MCP Agent"]);
  await people.getByText("Active recently · your account").waitFor();
  assert.equal(await people.getByRole("button", { name: /Go to the pointer/ }).count(), 0);
  assert.equal(await a.page.locator(".peer-cursor, .peer-edge").count(), 0);
  await a.page.keyboard.press("Escape");

  // People fill the stack and the "+N" count, and the agents stay named beside it.
  for (const [name, kind] of [["Mount Diablo", "web"], ["Point Reyes", "desktop"], ["Big Sur", "web"], ["Mono Lake", "web"]]) {
    await send("/presence", "POST", { client: crypto.randomUUID(), kind, name, visible: true, editing: false, cursor: null, trail: [] });
  }
  agents = [agent("mine", true), agent("theirs", false)];
  await chip.getByText("MCP ×2").waitFor();
  assert.equal(await a.page.locator(".presence .more").innerText(), "+1");
  assert.equal(await button.getAttribute("aria-label"), "5 windows open, 2 MCP agents active recently");

  for (const scheme of ["light", "dark"]) {
    await a.page.emulateMedia({ colorScheme: scheme });
    for (const [size, width, height] of [["wide", 1100, 700], ["phone", 390, 760], ["narrow", 320, 700]]) {
      await a.page.setViewportSize({ width, height });
      // A phone shows one face beside the chip, and counts the rest.
      await a.page.locator(".presence .more").getByText(width > 560 ? "+1" : "+3", { exact: true }).waitFor();
      await chip.waitFor();
      // The chip and the whole title bar stay on screen.
      const overflow = await a.page.locator(".filebar").evaluate(bar => Math.max(0, ...[...bar.querySelectorAll("button, input")]
        .filter(item => item.checkVisibility() && !item.closest("[popover]")).map(item => item.getBoundingClientRect().right - innerWidth)));
      assert.ok(overflow <= 0, `${scheme} ${size}: the title bar overflows by ${overflow}px`);
      await shot(a, `presence-agent-${size}-${scheme}-bar`);
      await button.click();
      await people.getByText("Active recently · another account").waitFor();
      assert.ok((await people.getByLabel("Your name").boundingBox()).width > 200, `${scheme} ${size}: the name field is squeezed`);
      assert.deepEqual((await people.locator("strong").allInnerTexts()).filter(text => text.startsWith("MCP")), ["MCP Agent", "MCP Agent 2"]);
      await shot(a, `presence-agent-${size}-${scheme}`);
      await a.page.keyboard.press("Escape");
    }
  }

  // Once the room stops listing an agent, its chip goes.
  agents = [];
  await chip.waitFor({ state: "detached" });
});

test("stop beating offline, leave when closed, and never join from a local draft", async t => {
  const { open, a } = await setup(t);
  const b = await open("B");
  await b.list.waitFor();
  // Offline stops the beats. A closed window leaves at once.
  await b.context.setOffline(true);
  await b.page.waitForTimeout(300);
  const quiet = b.calls.length;
  await b.page.waitForTimeout(3000);
  assert.equal(b.calls.length, quiet);
  await b.context.setOffline(false);
  await b.list.waitFor();
  await a.page.close();
  await b.list.waitFor({ state: "detached", timeout: 6000 });

  // Local drafts never join a room.
  const local = [];
  b.page.on("request", request => local.push(request.url()));
  await b.page.goto(server.url + "/?local");
  await b.page.locator(".canvas").waitFor();
  await b.page.waitForTimeout(5000);
  assert.deepEqual(local.filter(url => url.includes("/presence")), []);
});
});
