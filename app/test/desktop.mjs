// Run after npm run build. The desktop, its browser and the library are synthetic; see desktop-fixture.mjs.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { installDesktop, picture, pictureId, site, syntheticDesktop } from "./desktop-fixture.mjs";
import { boardId } from "./documents-fixture.mjs";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function launch(t, { viewport = { width: 1280, height: 860 }, desktop = syntheticDesktop() } = {}) {
  const context = await browser.newContext({ viewport });
  t.after(() => context.close());
  await installDesktop(context, desktop);
  const page = await context.newPage();
  const failures = [];
  page.on("pageerror", error => failures.push(String(error)));
  t.after(() => {
    assert.deepEqual(failures, []);
    assert.deepEqual(desktop.direct, [], "cloud requests go only through the paired browser");
  });
  page.setDefaultTimeout(8000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  return { page, desktop };
}

const documents = page => page.getByRole("dialog", { name: "My documents" });
const card = (page, n) => page.locator(`[data-doc="${boardId(n)}"]`);
const fileMenu = async (page, name) => {
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const status = (page, text) => page.locator(".compact-status").getByText(text, { exact: true }).waitFor();
// A draft that is opened and not edited says "Local draft".
const localEditor = page => page.locator(".compact-status").getByText(/^(Local draft|Saved locally)$/).waitFor();
const title = page => page.getByRole("textbox", { name: "Board title" });
async function rename(page, text) {
  await title(page).fill(text);
  await page.keyboard.press("Enter");
}
async function signIn(page, desktop) {
  await fileMenu(page, "My documents");
  await documents(page).getByRole("button", { name: /^Sign in/ }).click();
  await page.getByLabel("Pairing code").waitFor();
  desktop.connect();
  await card(page, 1).waitFor();
}
async function openFirst(page, desktop) {
  await signIn(page, desktop);
  await card(page, 1).locator(".doc-open").click();
  await documents(page).waitFor({ state: "hidden" });
  await status(page, "Saved to cloud");
}
const stored = page => page.evaluate(async () => {
  const images = await new Promise((resolve, reject) => {
    const open = indexedDB.open("vic-jam:images", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const keys = open.result.transaction("images").objectStore("images").getAllKeys();
      keys.onsuccess = () => { open.result.close(); resolve(keys.result); };
    };
  });
  return { images, local: { ...localStorage }, session: { ...sessionStorage } };
});

describe("My documents on the desktop", { concurrency: 4 }, () => {
  test("signing in is offered, never assumed, and shows the same gallery without sending a draft", async t => {
    const { page, desktop } = await launch(t);
    await status(page, "Saved locally");
    assert.deepEqual([desktop.commands, desktop.requests], [[], []], "starting the app signs in to nothing");
    await fileMenu(page, "My documents");
    await documents(page).getByText("signing in never uploads them").waitFor();
    assert.equal(await page.locator("[data-doc]").count(), 0);
    await page.getByRole("tab", { name: /^On this device/ }).click();
    await page.getByRole("list", { name: "On this device" }).getByText("Antenna placement sketch").waitFor();
    await page.getByRole("tab", { name: /^Cloud documents/ }).click();

    await documents(page).getByRole("button", { name: "Sign in" }).click();
    assert.equal(await page.getByLabel("Pairing code").inputValue(), "49152-0123456789ab");
    await page.keyboard.press("Escape");
    await documents(page).waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.querySelector(".pair-code"));
    assert.deepEqual(desktop.commands, ["start_sharing", "stop_sharing"], "closing cancels the pairing");

    await signIn(page, desktop);
    await card(page, 1).locator(".doc-preview[data-state=ready] img").waitFor();
    await page.getByRole("tab", { name: /^Cloud documents 9/ }).waitFor();
    await page.getByRole("button", { name: "Actions for Telemetry ingest path" }).click();
    await page.getByRole("menu", { name: "Actions for Telemetry ingest path" })
      .getByText("Delete it in your browser. The desktop app can’t delete cloud drawings.").waitFor();
    await page.keyboard.press("Escape");
    assert.ok(desktop.requests.every(request => /^(GET \/api\/(library|boards)|POST \/api\/library\/refresh)/.test(request)), desktop.requests.join("\n"));
  });

  test("a cloud drawing opens with its picture, autosaves, and reopens with the changes", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    await page.locator(".board-image img").waitFor();
    assert.equal(await page.locator(".board-image img").evaluate(img => img.naturalWidth), 160);
    await rename(page, "Edited on the desktop");
    await status(page, "Saved to cloud");
    await page.waitForFunction(() => document.querySelector(".compact-status").textContent === "Saved to cloud");
    await assertEventually(() => desktop.library.boards.get(boardId(1)).title === "Edited on the desktop");

    await fileMenu(page, "Share");
    assert.equal(await page.getByLabel("Board edit link").inputValue(), `${site}/b/${boardId(1)}`);
    await page.getByRole("button", { name: "Close sharing" }).click();

    await fileMenu(page, "My documents");
    await card(page, 1).getByText("Current", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Actions for Retry states" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByLabel("New title for Retry states").fill("Renamed in the gallery");
    await page.keyboard.press("Enter");
    await card(page, 2).getByText("Renamed in the gallery").waitFor();
    await card(page, 2).locator(".doc-open").click();
    await assertEventually(async () => await title(page).inputValue() === "Renamed in the gallery");
    await fileMenu(page, "My documents");
    await card(page, 1).locator(".doc-open").click();
    await assertEventually(async () => await title(page).inputValue() === "Edited on the desktop");
  });

  test("losing the connection keeps the drawing editable, and signing in again syncs it", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    desktop.offline = true;
    await rename(page, "Edited on a bad network");
    await status(page, "Sync error");
    desktop.drop();
    const banner = page.getByRole("region", { name: "Cloud connection" });
    await banner.getByText(/You can keep drawing/).waitFor();
    await rename(page, "Edited while disconnected");
    await status(page, "Offline");
    assert.notEqual(desktop.library.boards.get(boardId(1)).title, "Edited while disconnected");

    desktop.offline = false;
    await banner.getByRole("button", { name: "Sign in again" }).click();
    await banner.getByLabel("Pairing code").waitFor();
    desktop.connect();
    await banner.waitFor({ state: "detached" });
    await assertEventually(() => desktop.library.boards.get(boardId(1)).title === "Edited while disconnected");
    await status(page, "Saved to cloud");
  });

  test("someone else's newer version is never overwritten", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    const theirs = desktop.library.boards.get(boardId(1));
    desktop.library.boards.set(boardId(1), { ...theirs, title: "Changed on the web", revision: theirs.revision + 1 });
    await rename(page, "Changed here too");
    await status(page, "Conflict");
    assert.equal(desktop.library.boards.get(boardId(1)).title, "Changed on the web");
    await page.getByRole("button", { name: "Open cloud version" }).click();
    await assertEventually(async () => await title(page).inputValue() === "Changed on the web");
    await fileMenu(page, "My documents");
    await page.getByRole("tab", { name: /^On this device/ }).click();
    await page.getByRole("list", { name: "On this device" }).getByText("Changed here too").waitFor();
  });

  test("the web and the desktop see each other, and a save on the web appears here", async t => {
    const { page, desktop } = await launch(t);
    await localEditor(page);
    desktop.peers = [{ id: "w", kind: "web", name: "Bodie", mine: true, color: 1, visible: true, editing: false, cursor: null, trail: [] }];
    await openFirst(page, desktop);
    await page.getByRole("button", { name: "2 windows have this board open" }).click();
    const people = page.getByRole("dialog", { name: "Who is here" });
    await people.getByText("You · Desktop").waitFor();
    await people.getByText("You · Web").waitFor();
    await page.keyboard.press("Escape");
    assert.ok(desktop.beats.length && desktop.beats.every(beat => beat.kind === "desktop"));

    const saved = desktop.library.boards.get(boardId(1));
    desktop.library.boards.set(boardId(1), { ...saved, title: "Saved on the web", revision: saved.revision + 1 });
    await assertEventually(async () => await title(page).inputValue() === "Saved on the web");

    // Nobody is claimed to be here without a connection, and beats stop with it.
    desktop.drop();
    await page.getByText(/You can keep drawing/).waitFor();
    await page.locator(".presence").waitFor({ state: "detached" });
    const beats = desktop.beats.length;
    await page.waitForTimeout(1500);
    assert.equal(desktop.beats.length, beats);
  });

  test("signing out closes the drawing and leaves no cloud titles or pictures", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    await page.locator(".board-image img").waitFor();
    await assertEventually(async () => (await stored(page)).images.includes(pictureId));
    await fileMenu(page, "Settings");
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await settings.getByRole("tab", { name: "Cloud" }).click();
    await settings.getByText("Connected to jam.victoryfor.dev").waitFor();
    await settings.getByRole("button", { name: "Sign out" }).click();
    await localEditor(page);
    assert.equal(desktop.commands.at(-1), "stop_sharing");
    await assertEventually(async () => !(await stored(page)).images.length);
    const { local, session } = await stored(page);
    // The seeded recovery copy belongs to the browser build's storage, not to this account.
    delete local["vic-jam:web-outbox:synthetic"];
    const text = JSON.stringify([local, session]);
    for (const [id, board] of desktop.library.boards) assert.ok(!text.includes(id) && (!board.title || board.title === "Storage decision" || !text.includes(board.title)), board.title);
    assert.equal(text.includes("vic-jam:account:"), false);
    await fileMenu(page, "My documents");
    await documents(page).getByRole("button", { name: "Sign in" }).waitFor();
  });

  test("unsynced edits survive signing out, hidden from the next account", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    desktop.offline = true;
    await rename(page, "Only on this computer");
    await status(page, "Sync error");
    await fileMenu(page, "My documents");
    await documents(page).getByRole("button", { name: "Sign out" }).click();
    await documents(page).getByText("1 cloud drawing has edits that aren’t in the cloud yet.").waitFor();
    await documents(page).getByRole("button", { name: "Stay signed in" }).click();
    await documents(page).getByRole("button", { name: "Sign out" }).click();
    await documents(page).getByRole("group", { name: "Confirm sign out" }).getByRole("button", { name: "Sign out" }).click();
    await assertEventually(async () => await title(page).inputValue() !== "Only on this computer");

    desktop.offline = false;
    desktop.account = "b".repeat(64);
    await fileMenu(page, "My documents");
    await documents(page).getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Pairing code").waitFor();
    desktop.connect();
    await documents(page).getByText("No cloud documents yet").waitFor();
    await page.getByRole("tab", { name: /^On this device/ }).click();
    await page.getByText("1 cloud drawing has unsynced edits on this computer.").waitFor();
    assert.equal(await page.getByText("Only on this computer", { exact: true }).count(), 0);
    await documents(page).getByRole("button", { name: "Sign out" }).click();

    desktop.account = "a".repeat(64);
    await page.getByRole("tab", { name: /^Cloud documents/ }).click();
    await documents(page).getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Pairing code").waitFor();
    desktop.connect();
    await card(page, 1).getByText("Unsynced on this device").waitFor();
    await page.getByRole("tab", { name: /^On this device/ }).click();
    await page.getByRole("list", { name: "On this device" }).getByText("Only on this computer").click();
    await assertEventually(() => desktop.library.boards.get(boardId(1)).title === "Only on this computer");
  });

  test("local work stays local: new boards, drafts, Share and Save as before", async t => {
    const { page, desktop } = await launch(t);
    await signIn(page, desktop);
    await page.keyboard.press("Escape");
    page.on("dialog", dialog => void dialog.accept());
    await fileMenu(page, "New board");
    await rename(page, "Stays here");
    await status(page, "Saved locally");
    await fileMenu(page, "Local drafts");
    const drafts = page.getByRole("dialog", { name: "Local drafts" });
    await drafts.getByText("Antenna placement sketch").waitFor();
    assert.equal(await drafts.getByText("Telemetry ingest path").count(), 0);
    await page.keyboard.press("Escape");
    await fileMenu(page, "Save JSON");
    await assertEventually(() => desktop.commands.includes("save_board_file"));
    await fileMenu(page, "Share");
    await page.getByRole("button", { name: "Create review link" }).waitFor();
    await page.getByText("Connected to jam.victoryfor.dev").first().waitFor();
    await page.getByRole("button", { name: "Close sharing" }).click();
    assert.equal(desktop.requests.some(request => /^(PUT|POST) \/api\/boards/.test(request)), false);

    // From a cloud drawing, New board still starts a local one. The gallery starts a cloud one.
    await fileMenu(page, "My documents");
    await card(page, 1).locator(".doc-open").click();
    await status(page, "Saved to cloud");
    await fileMenu(page, "New board");
    await localEditor(page);
    assert.equal(desktop.requests.some(request => /^(PUT|POST) \/api\/boards/.test(request)), false);
    await fileMenu(page, "My documents");
    await documents(page).getByRole("button", { name: "New document" }).click();
    await status(page, "Saved to cloud");
    assert.equal(desktop.requests.filter(request => /^POST \/api\/boards\/[^/]+\/edit$/.test(request)).length, 1);
  });

  test("a picture kept in a local draft stays after signing out", async t => {
    const { page, desktop } = await launch(t);
    await openFirst(page, desktop);
    await page.locator(".board-image img").waitFor();
    desktop.drop();
    await page.getByRole("button", { name: "Keep as local draft" }).click();
    await assertEventually(async () => /\(recovered\)$/.test(await title(page).inputValue()));
    await fileMenu(page, "Settings");
    await page.getByRole("tab", { name: "Cloud", exact: true }).click();
    await page.getByRole("button", { name: "Sign in again" }).click();
    await page.getByLabel("Pairing code").waitFor();
    desktop.connect();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(900);
    assert.deepEqual((await stored(page)).images, [pictureId]);
    await page.locator(".board-image img").waitFor();
  });

  for (const viewport of [{ width: 390, height: 780 }, { width: 700, height: 600 }]) {
    test(`the connection fits ${viewport.width} pixels`, async t => {
      const { page, desktop } = await launch(t, { viewport });
      const spill = () => page.locator("dialog[open]").evaluate(root => [...root.querySelectorAll("[role=tab], header button, .docs-place *, .settings-pane *")]
        .filter(el => { const box = el.getBoundingClientRect(), edge = root.getBoundingClientRect(); return box.width && (box.left < edge.left - .5 || box.right > edge.right + .5); })
        .map(el => el.textContent || el.className));
      await fileMenu(page, "Settings");
      await page.getByRole("tab", { name: "Cloud", exact: true }).click();
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByLabel("Pairing code").waitFor();
      assert.deepEqual(await spill(), []);
      desktop.connect();
      await page.getByText("Connected to jam.victoryfor.dev").waitFor();
      assert.deepEqual(await spill(), []);
      await page.keyboard.press("Escape");
      await fileMenu(page, "My documents");
      await card(page, 1).waitFor();
      assert.deepEqual(await spill(), []);
    });
  }

  test("a browser shows no desktop connection", async t => {
    const context = await browser.newContext();
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(server.resolvedUrls.local[0]);
    await fileMenu(page, "Settings");
    await page.getByRole("tab", { name: "About" }).waitFor();
    assert.equal(await page.getByRole("tab", { name: "Cloud", exact: true }).count(), 0);
  });
});

async function assertEventually(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  assert.fail("Expected state was not reached: " + check);
}
assert.ok(picture.length);
