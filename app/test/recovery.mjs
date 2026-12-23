// Run from app/ after building the app and installing worker dependencies.
// Tabs of one isolated browser profile keep unsynced edits to synthetic boards on a disposable local Worker.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { start } from "../../worker/test/runtime.ts";

const shots = process.env.RECOVERY_SHOTS && resolve(process.env.RECOVERY_SHOTS);
process.chdir("../worker");

let dir, server, browser;
before(async () => {
  await mkdir(".wrangler", { recursive: true });
  dir = await mkdtemp(resolve(".wrangler/recovery-"));
  server = await start(dir);
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.stop();
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function setup(t) {
  const id = crypto.randomUUID(), address = `${server.url}/b/${id}`, failures = [];
  const send = async (method, body) => {
    const response = await fetch(`${server.url}/api/boards/${id}/edit`, { method, body: body && JSON.stringify(body), headers: { Origin: server.url, "Content-Type": "application/json" } });
    assert.ok(response.ok, `${method} ${response.status}`);
    return (await response.json()).board;
  };
  await send("POST", { board: { formatVersion: 1, id, title: "Synthetic relay", revision: 0, nodes: [], edges: [] } });
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, colorScheme: "light" });
  t.after(async () => { await context.close(); assert.deepEqual(failures, []); });

  /** With a key, the tab arrives as a duplicate does: with the history state of the tab it was copied from. */
  async function open(key) {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => failures.push(String(error)));
    if (key) {
      await page.goto(`${server.url}/documents`);
      await page.evaluate(([key, path]) => history.replaceState({ webJournal: key }, "", path), [key, `/b/${id}`]);
      await page.reload();
    } else await page.goto(address);
    await page.getByLabel("Board title").waitFor();
    const status = page.locator(".compact-status");
    return { page, status: text => status.getByText(text, { exact: true }).waitFor(),
      panel: page.getByRole("region", { name: "Cloud save recovery" }), notice: page.getByRole("region", { name: "Unsynced edits on this device" }),
      title: () => page.getByLabel("Board title").inputValue(), key: () => page.evaluate(() => history.state.webJournal),
      async rename(title) {
        await page.getByLabel("Board title").fill(title);
        await page.keyboard.press("Enter");
      } };
  }
  const journals = page => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("vic-jam:web-outbox:")).map(([, value]) => JSON.parse(value).board.title));
  return { id, context, open, journals, saved: () => send("GET"),
    async elsewhere(title) {
      const board = await send("GET");
      await send("PUT", { board: { ...board, title, revision: board.revision + 1 }, baseRevision: board.revision, requestId: crypto.randomUUID() });
    },
    /** Edits without a connection, then closes the tab. */
    async leaveOffline(tab, title) {
      await tab.status("Saved to cloud");
      await context.setOffline(true);
      await tab.rename(title);
      await tab.status("Offline");
      await tab.page.close();
      await context.setOffline(false);
    } };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

describe("unsynced edits", { concurrency: 3 }, () => {
test("left by a closed tab load and sync in the next visit", async t => {
  const { open, saved, leaveOffline, journals } = await setup(t);
  await leaveOffline(await open(), "Edited offline");
  const next = await open();
  assert.equal(await next.title(), "Edited offline");
  await next.status("Saved to cloud");
  assert.equal((await saved()).title, "Edited offline");
  assert.deepEqual(await journals(next.page), []);
});

test("include text that was still being typed when the tab closed", async t => {
  const { open, saved } = await setup(t);
  const tab = await open(), other = await open();
  await other.status("Saved to cloud");
  await tab.page.getByRole("button", { name: "Add a box" }).click();
  await tab.page.getByLabel("Edit label").waitFor();
  await assertEventually(async () => (await saved()).nodes.length === 1);
  await tab.page.keyboard.type("Half typed");
  await tab.status("Editing…");
  await other.status("Unsynced edits in another tab");
  await tab.page.close();
  const next = await open();
  await next.page.locator(".shape").getByText("Half typed").waitFor();
  await next.status("Saved to cloud");
  assert.equal((await saved()).nodes[0].label, "Half typed");
  await other.status("Saved to cloud");
});

test("stay with the account that made them", async t => {
  const { context, open, saved, leaveOffline, journals } = await setup(t);
  await leaveOffline(await open(), "Edited offline");
  await context.route("**/api/desktop-session", route => route.fulfill({ status: 204, headers: { "X-Vic-Jam-Account": "b".repeat(64) } }));
  const theirs = await open();
  await theirs.status("Saved to cloud");
  assert.equal(await theirs.title(), "Synthetic relay");
  assert.deepEqual(await journals(theirs.page), ["Edited offline"]);
  await context.unroute("**/api/desktop-session");
  const mine = await open();
  await mine.status("Saved to cloud");
  assert.equal((await saved()).title, "Edited offline");
});

test("give the conflict choice when the cloud changed, stay visible, and go only when discarded", async t => {
  const { id, open, saved, elsewhere, leaveOffline, journals } = await setup(t);
  await leaveOffline(await open(), "Mine offline");
  await elsewhere("Theirs");
  const tab = await open(), { page } = tab;
  await tab.status("Conflict");
  assert.equal(await tab.title(), "Mine offline");
  await tab.panel.getByRole("button", { name: "Open cloud version" }).click();
  await tab.status("Unsynced edits on this device");
  await tab.notice.waitFor();
  assert.equal(await tab.title(), "Theirs");
  await shot(page, "recovery-notice");
  // A later visit keeps that choice, still says so, and saves its own edits.
  const later = await open();
  await later.status("Unsynced edits on this device");
  await later.rename("Theirs, then mine");
  await assertEventually(async () => (await saved()).title === "Theirs, then mine");
  assert.deepEqual(await journals(page), ["Mine offline"]);

  // The draft opens by name, and while it is open no other tab can discard it.
  await later.notice.getByRole("button", { name: "Open unsynced edits" }).click();
  await later.status("Conflict");
  assert.equal(await later.title(), "Mine offline");
  await page.goto(`${server.url}/documents`);
  const card = page.locator(`[data-doc="${id}"]`), actions = page.getByRole("button", { name: /^Actions for Mine offline/ });
  await card.getByText("Unsynced on this device").waitFor();
  await page.getByRole("tab", { name: /^On this device/ }).click();
  await actions.click();
  await page.getByText("It is open in another tab. Close it there first.").waitFor();
  await later.page.close();

  await page.reload();
  await page.getByRole("tab", { name: /^On this device/ }).click();
  const confirm = page.getByRole("alertdialog");
  await actions.click();
  await page.getByRole("menuitem", { name: "Discard unsynced edits…" }).click();
  await confirm.getByText("These edits never reached the cloud").waitFor();
  await shot(page, "recovery-discard");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(await journals(page), ["Mine offline"]);
  await actions.click();
  await page.getByRole("menuitem", { name: "Discard unsynced edits…" }).click();
  await confirm.getByRole("button", { name: "Discard edits" }).click();
  await page.getByText("The unsynced edits to “Mine offline” were discarded.").waitFor();
  assert.deepEqual(await journals(page), []);
  await page.getByRole("tab", { name: /^Cloud documents/ }).click();
  assert.equal(await card.getByText("Unsynced on this device").count(), 0);
  await card.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Rename" }).waitFor();
  assert.equal((await saved()).title, "Theirs, then mine");
});

test("of a duplicated tab never stop or replace those of the first", async t => {
  const { context, open, saved, journals } = await setup(t);
  const one = await open();
  await one.status("Saved to cloud");
  const two = await open(await one.key());
  await two.status("Saved to cloud");
  assert.notEqual(await two.key(), await one.key());
  // Presence would show the second tab the first one's save. Without it, both edit the same revision.
  await context.route("**/presence", route => route.abort());
  await one.rename("Tab one");
  await assertEventually(async () => (await saved()).title === "Tab one");
  await two.rename("Tab two");
  await two.status("Conflict");
  await one.status("Unsynced edits in another tab");
  assert.equal(await one.notice.count(), 0);
  await one.rename("Tab one more");
  await assertEventually(async () => (await saved()).title === "Tab one more");
  assert.equal(await one.panel.count(), 0);
  await one.page.reload();
  await one.status("Unsynced edits in another tab");
  assert.equal(await one.title(), "Tab one more");
  assert.deepEqual(await journals(one.page), ["Tab two"]);
  // Once that tab closes, its draft is offered here.
  await two.page.close();
  await one.notice.waitFor();
});
});

async function assertEventually(check) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await new Promise(done => setTimeout(done, 100));
  }
  assert.fail("Timed out.");
}
