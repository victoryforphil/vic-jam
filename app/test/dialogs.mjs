// Run after npm run build. A new headless profile, a loopback preview and a stubbed cloud API.
// DIALOG_SHOTS=<folder> also saves screenshots.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const shots = process.env.DIALOG_SHOTS && resolve(process.env.DIALOG_SHOTS);
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const id = "11111111-2222-4333-8444-555555555555";
const board = {
  formatVersion: 1, id, title: "Synthetic relay", revision: 1, edges: [],
  nodes: [{ id: "bay", type: "section", x: 0, y: 0, width: 420, height: 260, label: "Test bay" }],
};

let server, browser;
before(async () => {
  // No config file, so no /api proxy: a request the browser stub misses cannot reach a local service.
  server = await preview({ configFile: false, preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** A window on the preview. Every /api call is answered here, so nothing reaches a real service. */
async function open(t, path, { size = "desktop", colorScheme = "light", saved, cloud, scripts = true } = {}) {
  const context = await browser.newContext({ viewport: sizes[size], colorScheme });
  t.after(() => context.close());
  if (saved) await context.addInitScript(value => localStorage.setItem("vic-jam:appearance", value), saved);
  await context.route("**/api/**", route => cloud && route.request().url().endsWith(`/api/boards/${id}/edit`)
    ? route.fulfill({ json: { board } }) : route.fulfill({ status: 404, json: { error: "Not found" } }));
  // Without the app bundle the page shows exactly what a browser can paint before React starts.
  if (!scripts) await context.route("**/assets/*.js", route => route.request().url().endsWith("/appearance.js") ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(new URL(path, server.resolvedUrls.local[0]).href);
  // The stub has no document library. Clear its notice so it does not cover what is under test.
  if (cloud && scripts && path.startsWith("/b/")) await page.getByRole("button", { name: "Dismiss" }).click();
  return page;
}

const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const box = locator => locator.boundingBox();
const theme = page => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
const focused = locator => locator.and(locator.page().locator(":focus")).waitFor();

test("the export dialog is one column with every control inside it", async t => {
  for (const [size, colorScheme] of [["desktop", "light"], ["desktop", "dark"], ["phone", "light"], ["phone", "dark"]]) {
    const page = await open(t, `/b/${id}`, { size, colorScheme, cloud: true });
    for (const kind of ["PNG", "SVG"]) {
      await page.locator(".section .caption").click({ button: "right" });
      await page.getByRole("menuitem", { name: `Save as ${kind}` }).click();
      const dialog = page.getByRole("dialog", { name: `Export ${kind}` });
      await dialog.getByRole("img", { name: "Preview of Test bay" }).waitFor();
      const outer = await box(dialog), title = await box(dialog.getByRole("heading"));
      const picture = await box(dialog.locator(".export-preview"));
      assert.ok(title.y + title.height <= picture.y, "title above the preview");
      assert.ok(picture.x - outer.x >= 12 && picture.width >= outer.width - 42, "full-width preview with padding");
      for (const control of await dialog.locator("img, button, input, .iu-segments").all()) {
        const inner = await box(control);
        if (!inner || inner.width <= 1) continue; // Segmented radios are visually hidden.
        assert.ok(inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width, `${kind} ${size}: control inside the dialog`);
      }
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), "no sideways scroll");
      await shot(page, `export-${kind.toLowerCase()}-${size}-${colorScheme}`);
      await dialog.getByRole("button", { name: "Close export" }).click();
      await dialog.waitFor({ state: "detached" });
    }
  }
});

test("both Share dialogs space their controls and close the same three ways", async t => {
  for (const [path, name] of [["/?local", "Share"], [`/b/${id}`, "Share cloud board"]]) {
    const page = await open(t, path, { cloud: true });
    const menu = page.getByRole("button", { name: "File menu" });
    const dialog = page.getByRole("dialog", { name, exact: true });
    for (const dismiss of [
      () => page.mouse.click(40, 500),
      () => page.keyboard.press("Escape"),
      () => dialog.getByRole("button", { name: "Close sharing" }).click(),
    ]) {
      await menu.click();
      await page.getByRole("menuitem", { name: "Share" }).click();
      await dialog.waitFor();
      await dialog.getByRole("heading", { name, exact: true }).click(); // A click inside keeps it open.
      assert.equal(await dialog.count(), 1);
      if (name === "Share cloud board") {
        const field = await box(dialog.getByRole("textbox", { name: "Board edit link" }));
        const copy = await box(dialog.getByRole("button", { name: "Copy edit link" }));
        assert.ok(copy.y - (field.y + field.height) >= 8, "space between the field and the button");
        await shot(page, "share-cloud");
      }
      await dismiss();
      await dialog.waitFor({ state: "detached" });
      await focused(menu);
    }
  }
});

test("loading and unavailable pages use the saved theme, then the system theme, from the first paint", async t => {
  for (const [colorScheme, saved, expected] of [["light", undefined, "light"], ["dark", undefined, "dark"], ["light", "dark", "dark"], ["dark", "light", "light"]]) {
    const first = await open(t, `/b/${id}`, { colorScheme, saved, scripts: false });
    assert.equal(await theme(first), expected, "before the app starts");
    for (const [path, message] of [[`/b/${id}`, "Board unavailable"], ["/#view", "Review unavailable"]]) {
      const page = await open(t, path, { colorScheme, saved });
      await page.getByText(message).waitFor();
      assert.equal(await theme(page), expected);
      if (expected === "light") {
        assert.equal(await page.locator(".review-message").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(255, 255, 255)");
        if (!saved && message === "Board unavailable") await shot(page, "unavailable-light");
      }
    }
  }
});

test("the snapping menu shows the whole settings button", async t => {
  for (const size of ["desktop", "phone"]) {
    const page = await open(t, "/?local", { size });
    await page.getByRole("button", { name: "Snapping", exact: true }).click();
    const button = page.getByRole("button", { name: "Snapping settings…" });
    await button.waitFor();
    await page.waitForFunction(() => document.querySelector(".snap-options").getBoundingClientRect().top > 100); // Placed just after opening.
    assert.ok(await button.evaluate(el => {
      const label = el.querySelector(".iu-button-label"), outer = el.getBoundingClientRect(), inner = label.getBoundingClientRect();
      return label.scrollWidth <= label.clientWidth && inner.left >= outer.left && inner.right <= outer.right && outer.right <= innerWidth;
    }), `label cut at ${size} width`);
    await shot(page, `snapping-${size}`);
  }
});
