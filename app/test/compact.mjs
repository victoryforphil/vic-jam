// Run from app after npm run build. The temporary Chrome profile never sees user drafts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { createServer, preview } from "vite";

test("compact tools preserve the board, keyboard flow and single-click drawing", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const full = await createServer({
    cacheDir: "node_modules/.vite-full",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    resolve: { alias: { "/src/main.tsx": resolve("test/full.tsx") } },
  });
  await full.listen();
  t.after(() => full.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());

  for (const width of [1440, 390]) for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 740 : 1000 }, colorScheme });
    page.setDefaultTimeout(4000);
    // Preview has no Worker. Failing every API request keeps the web build offline, with drafts in this profile.
    await page.route("**/api/**", route => route.abort());
    await page.goto(server.resolvedUrls.local[0]);
    const button = name => page.getByRole("button", { name, exact: true });
    const press = key => page.keyboard.press(key);
    const options = page.locator(".compact-tools :popover-open");
    const board = () => page.evaluate(() => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));
    const focused = locator => locator.evaluate(el => el === document.activeElement);
    // The status can still read "Saved locally" just after an edit, so wait for the stored labels themselves.
    const stored = async (...labels) => {
      await page.waitForFunction(expected => {
        const id = localStorage.getItem("vic-jam:last-board");
        const nodes = JSON.parse(localStorage.getItem("vic-jam:board:" + id))?.nodes;
        return JSON.stringify(nodes?.map(node => node.label)) === expected;
      }, JSON.stringify(labels));
      await page.getByText("Saved locally", { exact: true }).waitFor();
    };
    const menu = button("File menu");
    const item = name => page.getByRole("menuitem", { name, exact: true });
    await page.locator('[data-layout="compact"]').waitFor();
    assert.equal(await page.locator(".filebar button:visible").count(), 1);
    assert.ok(await page.getByText("Vic Jam", { exact: true }).isVisible());
    const titleInput = page.getByLabel("Board title");
    await titleInput.fill("Release review");
    await press("Enter");
    await menu.focus();
    await press("ArrowDown");
    await page.locator(".file-actions button:focus").waitFor();
    assert.ok(await focused(item("New board")));
    const [bar, list] = await Promise.all([page.locator(".filebar").boundingBox(), page.locator(".file-actions").boundingBox()]);
    assert.deepEqual([list.x, list.width, list.y - bar.y - bar.height], [bar.x, bar.width, 8]);
    if (width === 390) {
      const header = await page.locator(".filebar").boundingBox();
      const panel = await page.getByRole("menu", { name: "File menu" }).boundingBox();
      assert.equal(panel.x, header.x);
      assert.equal(panel.width, header.width);
      assert.equal(panel.y - header.y - header.height, 8);
    }
    for (const name of ["New board", "Open JSON", "My documents", "Save JSON", "Share", "Settings"]) {
      assert.ok(await item(name).isVisible(), name);
    }
    await press("End");
    assert.ok(await focused(page.getByRole("menuitem", { name: /^About this build/ })));
    await press("ArrowUp");
    assert.ok(await focused(page.getByRole("menuitemradio", { name: "Dark" })));
    await press("Escape");
    assert.ok(await focused(menu));
    await menu.click();
    await item("Settings").click();
    await page.getByRole("dialog", { name: "Settings" }).waitFor();
    assert.equal(await page.getByLabel("Board name").inputValue(), "Release review");
    await press("Escape");
    assert.ok(await focused(menu));
    await menu.click();
    await item("My documents").click();
    const documents = page.getByRole("dialog", { name: "My documents" });
    await documents.waitFor();
    await press("Escape");
    await documents.waitFor({ state: "hidden" });
    assert.ok(await focused(menu));
    await menu.click();
    await item("Share").click();
    assert.ok(await focused(button("Close sharing")));
    await press("Escape");
    assert.ok(await focused(menu));
    const alternate = colorScheme === "dark" ? "Light" : "Dark";
    await menu.click();
    await page.getByRole("menuitemradio", { name: alternate }).click();
    assert.equal(await page.locator("html").getAttribute("data-appearance"), alternate.toLowerCase());
    await menu.click();
    await page.getByRole("menuitemradio", { name: "System" }).click();
    assert.equal(await page.locator("html").getAttribute("data-appearance"), colorScheme);
    await menu.click();
    await page.mouse.click(50, 520);
    assert.equal(await page.getByRole("menu", { name: "File menu" }).count(), 0);
    for (const name of ["Undo", "Redo", "Fit board", "Keyboard shortcuts"]) assert.ok(await button(name).isVisible(), name);
    // Phones wrap the dock into two rows of seven. Arrow keys read it as one list, across the wrap.
    const order = ["Select", "Pan", "Box", "Ellipse", "Decision", "More shapes", "Text", "Sheet", "Floating note",
      "Bent connector", "Straight connector", "Yarn connector", "Section", "Pen"];
    const keys = await page.locator(".compact-tools .iu-toolbar-group > button").evaluateAll(buttons =>
      buttons.map(el => ({ name: el.getAttribute("aria-label"), y: Math.round(el.getBoundingClientRect().y) })));
    assert.deepEqual(keys.map(key => key.name), order);
    const rows = [...Map.groupBy(keys, key => key.y).values()].map(row => row.length);
    assert.deepEqual(rows, width === 390 ? [7, 7] : [14]);
    await button("Select").focus();
    for (const name of [...order.slice(1), "Select"]) {
      await press("ArrowRight");
      assert.ok(await focused(button(name)), `ArrowRight reaches ${name}`);
    }
    await press("ArrowLeft");
    assert.ok(await focused(button("Pen")));
    await press("Home");
    assert.ok(await focused(button("Select")));
    await press("End");
    assert.ok(await focused(button("Pen")));
    await page.mouse.click(100, 200, { button: "right" });
    await page.getByRole("menu", { name: "Canvas actions" }).waitFor();
    await press("Escape");
    await button("Select").focus();
    await press("ArrowRight");
    await press("ArrowRight");
    assert.ok(await focused(button("Box")));
    await press("Enter");
    const white = button("Use fill #ffffff");
    const themeFill = button("Use theme default fill");
    await page.locator(".tool-fills > button:focus").waitFor();
    assert.ok(await focused(themeFill));
    await press("ArrowRight");
    assert.ok(await focused(button("Custom fill")));
    await press("ArrowLeft");
    assert.ok(await focused(themeFill));
    // Up moves one row: one column on wide screens, two on phones.
    await press("ArrowUp");
    assert.ok(await focused(width === 390 ? button("Use fill #ffefac") : white));
    await press("Home");
    assert.ok(await focused(button("Close tool options")));
    // The closed custom color popover holds a screen picker button. End and Down must skip what is not on screen.
    await press("End");
    assert.ok(await focused(button("Custom fill")));
    await press("ArrowDown");
    await options.waitFor({ state: "hidden" });
    assert.ok(await focused(button("Box")));
    await press("Enter");
    await page.locator(".tool-fills > button:focus").waitFor();
    await press("Escape");
    await options.waitFor({ state: "hidden" });
    assert.ok(await focused(button("Box")));
    assert.equal(await button("Box").getAttribute("aria-pressed"), "true");

    await button("Box").click();
    await page.locator(".tool-fills > button:focus").waitFor();
    const controls = await options.boundingBox();
    assert.ok(controls.x >= 8 && controls.x + controls.width <= width - 8);
    const dock = await page.locator(".compact-tools").boundingBox();
    const trigger = await button("Box").boundingBox();
    assert.ok(Math.abs(controls.x + controls.width / 2 - trigger.x - trigger.width / 2) < 1);
    assert.equal(dock.y - controls.y - controls.height, 8);
    const swatch = await button("Use fill #c9e5ff").boundingBox();
    const size = await button("Large").boundingBox();
    assert.ok(controls.height > controls.width && size.y + size.height < swatch.y);
    if (width === 390) {
      assert.ok(swatch.width >= 40 && swatch.height >= 40 && size.height >= 40);
      assert.equal((await white.boundingBox()).y, (await themeFill.boundingBox()).y);
    } else {
      assert.equal((await white.boundingBox()).x, swatch.x);
    }
    await button("Box").click();
    await options.waitFor({ state: "hidden" });
    assert.equal(await button("Box").getAttribute("aria-pressed"), "true");
    await button("Box").click();
    await button("Use fill #c9e5ff").click();
    await button("Large").click();
    // Press the board beside the open panel. On phones the panel reaches the middle of the window.
    await page.mouse.click(controls.x + controls.width + 48, 220);
    await page.keyboard.type("Route");
    await press("Enter");
    assert.equal(await options.count(), 0);
    assert.equal(await page.locator(".shape .caption").textContent(), "Route");
    await stored("Route");
    const snapshot = await board();
    const [{ label, width: w, height: h, fill }] = snapshot.nodes;
    assert.deepEqual([label, w, h, fill], ["Route", 224, 128, "#c9e5ff"]);
    await menu.click();
    const downloading = page.waitForEvent("download");
    await item("Save JSON").click();
    const download = await downloading;
    assert.equal(download.suggestedFilename(), "Release review.vicjam.json");
    assert.equal(await download.failure(), null);
    await button("Ellipse").click();
    await button("Close tool options").click();
    assert.ok(await focused(button("Ellipse")));
    assert.equal(await button("Ellipse").getAttribute("aria-pressed"), "true");
    await button("Ellipse").click();
    await button("Decision").click();
    assert.equal(await options.getAttribute("aria-label"), "Decision");
    await press("Shift+S");
    assert.equal(await options.count(), 0);
    assert.equal(await button("Section").getAttribute("aria-pressed"), "true");
    await button("Decision").click();
    await press("x");
    assert.equal(await options.count(), 0);
    assert.equal(await button("Bent connector").getAttribute("aria-pressed"), "true");
    await button("Bent connector").click();
    await page.locator(".tool-routes > button:focus").waitFor();
    assert.ok(await focused(button("Bent")));
    await press("ArrowDown");
    assert.ok(await focused(button("Straight")));
    await press("Enter");
    assert.equal(await button("Straight connector").getAttribute("aria-pressed"), "true");
    assert.equal(await options.count(), 0);
    assert.deepEqual(await board(), snapshot);
    await page.locator(".canvas").focus();
    await press("r");
    await press("Enter");
    await page.keyboard.type("Keyboard");
    await press("Enter");
    await stored("Route", "Keyboard");
    const placed = (await board()).nodes.at(-1);
    assert.deepEqual([placed.label, placed.width, placed.height, placed.fill], ["Keyboard", w, h, fill]);
    await press("Control+z");
    await press("Control+z");
    await stored("Route");
    const restored = await board();
    assert.deepEqual(restored.nodes, snapshot.nodes);
    await page.reload();
    await page.locator('[data-layout="compact"]').waitFor();
    assert.equal(await page.locator(".shape .caption").textContent(), "Route");
    assert.deepEqual(await board(), restored);

    for (const [layout, face] of [["compact", "Technical"], ["full", "Bookish"]]) {
      if (layout === "full") {
        await page.goto(full.resolvedUrls.local[0]);
        await page.locator('[data-layout="full"]').waitFor();
        assert.equal(await menu.count(), 0);
        await button("Share").click();
        await button("Close sharing").click();
        assert.ok(await focused(button("Share")));
        await button("Box").click();
        await page.mouse.click(width / 2, 220);
        await page.keyboard.type("Route");
        await press("Enter");
      }
      async function fileAction(name) {
        if (layout === "compact") {
          await menu.click();
          await item(name).click();
        } else await button(name).click();
      }
      const title = `Route review · ${layout}`;
      await fileAction("Settings");
      await page.getByLabel("Board name").fill(title);
      await button("Rename").click();
      await page.locator(".shape").last().click();
      await press("Enter");
      await page.keyboard.type(`Route ${layout}`);
      await press("Control+Enter");
      await page.keyboard.type("Next");
      await press("Enter");
      assert.ok(await focused(page.locator(".canvas")));
      await button("Font and size").click();
      await button(face).click();
      await page.waitForFunction(expected => {
        const id = localStorage.getItem("vic-jam:last-board");
        return JSON.parse(localStorage.getItem("vic-jam:board:" + id)).nodes.at(-1).typeface === expected;
      }, face);
      const saved = await board();
      assert.equal(saved.title, title);
      assert.equal(saved.nodes.at(-2).label, `Route ${layout}`);
      assert.equal(saved.nodes.at(-1).typeface, face);

      // The web build opens a fresh board at once. The full layout asks before it replaces this one.
      if (layout === "full") page.once("dialog", dialog => dialog.accept());
      await fileAction("New board");
      await page.locator(".shape").first().waitFor({ state: "hidden" });
      const draft = page.getByRole("button", { name: new RegExp(`^${title}`) });
      if (layout === "compact") {
        // The shipping layout lists this draft in My documents, under On this device. Reach it by keyboard.
        await menu.focus();
        await press("ArrowDown");
        await page.locator(".file-actions button:focus").waitFor();
        await press("ArrowDown");
        await press("ArrowDown");
        assert.ok(await focused(item("My documents")));
        await press("Enter");
        const documents = page.getByRole("dialog", { name: "My documents" });
        await documents.waitFor();
        await press("Tab");
        assert.ok(await focused(page.getByRole("tab", { name: /^Cloud documents/ })));
        await press(width === 390 ? "ArrowRight" : "ArrowDown");
        const device = page.getByRole("tab", { name: /^On this device/ });
        assert.ok(await focused(device));
        assert.equal(await device.getAttribute("aria-selected"), "true");
        await draft.waitFor();
        for (let i = 0; i < 12 && !await focused(draft); i++) await press("Tab");
        assert.ok(await focused(draft), "Tab reaches the saved draft");
        await press("Enter");
        await documents.waitFor({ state: "hidden" });
      } else {
        // Only the test entry renders the full layout, which still has the Local drafts dialog.
        await button("Local drafts").click();
        await draft.click();
      }
      await page.locator(`.caption[data-typeface="${face}"]`).waitFor();
      assert.equal(await page.locator(".jam").getAttribute("data-layout"), layout);
      assert.deepEqual(await board(), saved);
    }
    await page.close();
  }

  const desktop = await browser.newPage();
  await desktop.goto(new URL("/desktop", server.resolvedUrls.local[0]).href);
  await desktop.getByText("Vic Jam · Connect desktop").waitFor({ timeout: 4000 });
  assert.equal(await desktop.locator(".canvas").count(), 0);
});
