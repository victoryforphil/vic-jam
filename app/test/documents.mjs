// Run after npm run build. The library is synthetic and every test uses a new browser context.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { boardId, seedDevice, serveLibrary, syntheticLibrary } from "./documents-fixture.mjs";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function openLibrary(t, { path = "/documents", viewport = { width: 1280, height: 860 }, library = syntheticLibrary() } = {}) {
  const context = await browser.newContext({ viewport });
  t.after(() => context.close());
  await seedDevice(context);
  await serveLibrary(context, library);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(server.resolvedUrls.local[0].replace(/\/$/, "") + path);
  return { page, library };
}

const tab = (page, name) => page.getByRole("tab", { name });
const card = (page, n) => page.locator(`[data-doc="${boardId(n)}"]`);
const cloud = page => page.getByRole("list", { name: "Cloud documents" });
const focused = locator => locator.and(locator.page().locator(":focus")).waitFor();
const menu = async (page, name, action) => {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
};

describe("My documents", { concurrency: 4 }, () => {
  test("the gallery leads with real pictures and one line of detail", async t => {
    const { page } = await openLibrary(t);
    await card(page, 1).locator(".doc-preview[data-state=ready] img").waitFor();
    assert.ok(await card(page, 1).locator("img").evaluate(img => img.naturalWidth) >= 640);
    assert.equal(await card(page, 1).locator(".doc-about").innerText(), "Opened 4 min ago");
    assert.equal(await card(page, 2).locator(".doc-about").innerText(), "Unsynced on this device");
    await card(page, 9).getByText("Deleted by its creator").waitFor();
    assert.equal(await card(page, 9).locator(".doc-open").isDisabled(), true);
    await page.getByLabel("Sort by").selectOption("edited");
    await card(page, 1).getByText("Edited 8 min ago").waitFor();

    await page.getByRole("radio", { name: "List" }).check({ force: true });
    await card(page, 1).getByText("Opened 4 min ago").waitFor();
    await card(page, 1).getByText("Edited 8 min ago").waitFor();
    await page.reload();
    await card(page, 1).waitFor();
    assert.equal(await cloud(page).getAttribute("data-view"), "list");
  });

  test("the keyboard moves between cloud and device, which never mix", async t => {
    const { page } = await openLibrary(t);
    await card(page, 1).waitFor();
    await page.keyboard.press("Tab");
    await focused(tab(page, /^Cloud documents 9/));
    await page.keyboard.press("ArrowDown");
    await focused(tab(page, /^On this device.*includes unsynced changes.*3/));
    const device = page.getByRole("list", { name: "On this device" });
    assert.deepEqual(await device.locator(".doc-title").allInnerTexts(), ["Retry states", "Untitled", "Antenna placement sketch"]);
    assert.equal(await cloud(page).count(), 0);
    await device.getByText("Unsynced recovery draft").waitFor();
    await page.getByText("Hidden local drafts (1)").click();
    await page.getByRole("button", { name: "Reopen Parked idea and return it to Recents" }).waitFor();
    await page.keyboard.press("Shift+Tab");
    await tab(page, /^On this device/).focus();
    await page.keyboard.press("Home");
    await focused(tab(page, /^Cloud documents/));
    await page.keyboard.press("Tab");
    await focused(page.getByRole("radio", { name: "Gallery" }));
  });

  test("remove can be undone, and delete is separate, confirmed and for creators only", async t => {
    const { page, library } = await openLibrary(t);
    await card(page, 1).locator("img").waitFor();
    await menu(page, "Telemetry ingest path", "Remove from my documents");
    await card(page, 1).waitFor({ state: "detached" });
    await focused(page.getByRole("button", { name: "Undo removal: Telemetry ingest path" }));
    await page.keyboard.press("Enter");
    await card(page, 1).waitFor();
    assert.equal(library.deleted.has(boardId(1)), false);

    await page.getByRole("button", { name: "Actions for Review checklist" }).click();
    await page.getByText("Only the person who created it can delete it.").waitFor();
    await page.keyboard.press("Escape");

    const confirm = page.getByRole("alertdialog");
    await menu(page, "Storage decision", "Delete drawing…");
    await focused(confirm.getByRole("button", { name: "Cancel" }));
    await page.keyboard.press("Enter");
    await focused(page.getByRole("button", { name: "Actions for Storage decision" }));
    assert.equal(library.calls.some(call => call.startsWith("DELETE /api/boards")), false);
    await menu(page, "Storage decision", "Delete drawing…");
    await confirm.getByRole("button", { name: "Delete for everyone" }).click();
    await card(page, 4).waitFor({ state: "detached" });
    assert.deepEqual(library.calls.filter(call => call.startsWith("DELETE /api/boards")), [`DELETE /api/boards/${boardId(4)}/edit`]);
  });

  test("rename keeps the picture, and search counts its matches", async t => {
    const { page } = await openLibrary(t);
    await card(page, 3).locator("img").waitFor();
    await menu(page, "Checkout service map", "Rename");
    await card(page, 3).locator(".doc-preview").waitFor();
    await page.getByLabel("New title for Checkout service map").fill("Order map");
    await page.keyboard.press("Enter");
    await focused(card(page, 3).getByRole("button", { name: "Open Order map" }));
    await page.getByLabel("Search documents").fill("re");
    await page.getByText("matches for “re”").waitFor();
    await page.getByLabel("Search documents").fill("nothing here");
    await page.getByRole("button", { name: "Clear search" }).click();
    await card(page, 1).waitFor();
  });

  test("a lost connection or session says so and leaves the device drafts usable", async t => {
    const { page, library } = await openLibrary(t);
    await card(page, 1).waitFor();
    library.failing = "offline";
    await page.getByRole("button", { name: "Reload My documents" }).click();
    await page.getByText(/Last synced .* Drafts under On this device still work/).waitFor();
    await card(page, 1).waitFor();
    library.failing = "signin";
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await page.getByRole("button", { name: "Sign in again" }).waitFor();
    assert.equal(await page.locator("[data-doc]").count(), 0);
    await tab(page, /^On this device/).click();
    await page.getByRole("list", { name: "On this device" }).getByText("Antenna placement sketch").waitFor();
  });

  test("a long library loads the rest on request", async t => {
    const { page } = await openLibrary(t, { library: syntheticLibrary({ extra: 60 }) });
    await page.getByRole("button", { name: "Show more (19)" }).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-doc]").length === 69);
  });

  test("Rename, Undo, Show more, Clear search and Hide keep the keyboard's place", async t => {
    const { page } = await openLibrary(t, { library: syntheticLibrary({ extra: 60 }) });
    const actions = page.getByRole("button", { name: "Actions for Checkout service map" });
    await card(page, 3).waitFor();
    for (const leave of ["Escape", "Cancel"]) {
      await menu(page, "Checkout service map", "Rename");
      await focused(page.getByLabel("New title for Checkout service map"));
      if (leave === "Cancel") await page.getByRole("button", { name: "Cancel", exact: true }).press("Enter");
      else await page.keyboard.press("Escape");
      await focused(actions);
    }

    await menu(page, "Telemetry ingest path", "Remove from my documents");
    await focused(page.getByRole("button", { name: "Undo removal: Telemetry ingest path" }));
    await page.keyboard.press("Enter");
    await focused(card(page, 1).locator(".doc-open"));

    await page.getByRole("button", { name: "Show more (19)" }).press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("[data-doc]").length === 69);
    await focused(cloud(page).locator("li").nth(50).locator(".doc-open"));

    const search = page.getByLabel("Search documents");
    await search.fill("nothing here");
    await page.getByRole("button", { name: "Clear search" }).press("Enter");
    await focused(search);

    await tab(page, /^On this device/).click();
    await menu(page, "Untitled (Local draft 2 · Revision 3)", "Hide from this list");
    await focused(page.getByRole("button", { name: "Antenna placement sketch", exact: false }).and(page.locator(".doc-open")));
    await menu(page, "Antenna placement sketch (Local draft 1 · Revision 12)", "Hide from this list");
    // The list now ends with the recovery copy, so it takes the focus.
    await focused(page.getByRole("list", { name: "On this device" }).locator(".doc-open"));
  });

  for (const width of [1280, 660, 390, 320]) {
    test(`three-digit counts show in full at ${width} pixels`, async t => {
      const { page } = await openLibrary(t, { viewport: { width, height: 800 }, library: syntheticLibrary({ extra: 110 }) });
      await page.locator(".docs-count").first().getByText("119").waitFor();
      // The fixture has three device drafts. Give that tab three digits too, beside its unsynced icon.
      const cut = await page.locator(".my-documents [role=tab]").evaluateAll(tabs => tabs.flatMap(tab => {
        const count = tab.querySelector(".docs-count");
        count.textContent = "888";
        const label = count.parentElement, box = count.getBoundingClientRect(), edge = label.getBoundingClientRect();
        return label.scrollWidth > label.clientWidth || box.right > edge.right + .5 ? [label.textContent] : [];
      }));
      assert.deepEqual(cut, []);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/counts-${width}.png` });
    });
  }

  for (const viewport of [{ width: 390, height: 780 }, { width: 320, height: 560 }, { width: 700, height: 600 }]) {
    test(`the page and the dialog fit ${viewport.width} pixels`, async t => {
      for (const path of ["/documents", "/?local"]) {
        const { page } = await openLibrary(t, { path, viewport });
        if (path !== "/documents") {
          await page.getByRole("button", { name: "File menu" }).click();
          await page.getByRole("menuitem", { name: "My documents" }).click();
        }
        await card(page, 1).waitFor();
        for (const view of ["List", "Gallery"]) {
          await page.getByRole("radio", { name: view }).check({ force: true });
          for (const place of [/^On this device/, /^Cloud documents/]) {
            await tab(page, place).click();
            const spill = await page.locator(".my-documents").evaluate(root => {
              const edge = root.getBoundingClientRect();
              return [root.querySelector(".settings-pane")].filter(el => el.scrollWidth > el.clientWidth).map(() => "pane")
                .concat([...root.querySelectorAll("[role=tab] .iu-button-label, .docs-title, .docs-title > *")].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => "clipped " + el.textContent))
                .concat([...root.querySelectorAll("[role=tab], header button, header label, .docs-title > *, .docs-tools > *")]
                  .filter(el => { const box = el.getBoundingClientRect(); return box.width && (box.left < edge.left || box.right > edge.right + .5); })
                  .map(el => el.textContent || el.className));
            });
            assert.deepEqual(spill, [], `${path} ${view}`);
          }
        }
        const title = await page.locator(".docs-title").boundingBox(), head = await page.locator(".my-documents > header").boundingBox();
        assert.ok(title.x + title.width <= head.x + .5);
        if (path !== "/documents") {
          await page.keyboard.press("Escape");
          await page.getByRole("dialog", { name: "My documents" }).waitFor({ state: "hidden" });
        }
      }
    });
  }
});
