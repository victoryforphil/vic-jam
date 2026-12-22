// Run from app after npm run build. The temporary Chrome profile never sees user drafts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("compact tools preserve the board, keyboard flow and single-click drawing", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());

  for (const width of [1440, 390]) for (const colorScheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 740 : 1000 }, colorScheme });
    page.setDefaultTimeout(4000);
    await page.goto(server.resolvedUrls.local[0]);
    const button = name => page.getByRole("button", { name, exact: true });
    const press = key => page.keyboard.press(key);
    const options = page.locator(".compact-tools :popover-open");
    const board = () => page.evaluate(() => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));
    const focused = locator => locator.evaluate(el => el === document.activeElement);
    await button("Compact toolbar").click();
    await page.reload();
    await page.locator('[data-layout="compact"]').waitFor();
    for (const name of ["New board", "Open JSON", "Save JSON", "Share", "Undo", "Redo", "Fit board", "Help"]) {
      assert.ok(await button(name).isVisible(), name);
    }
    await button("Settings").click();
    await page.getByRole("dialog", { name: "Settings" }).waitFor();
    await press("Escape");
    assert.ok(await focused(button("Settings")));
    assert.ok(await button("Appearance").isVisible());
    await button("Share").click();
    await button("Close sharing").click();
    await button("Select").focus();
    await press("ArrowRight");
    await press("ArrowRight");
    assert.ok(await focused(button("Box")));
    await press("Enter");
    const white = button("Use fill #ffffff");
    await page.locator(".tool-fills > button:focus").waitFor();
    assert.ok(await focused(white));
    await press("ArrowUp");
    assert.ok(await focused(button(width === 390 ? "Use fill #fdd2c0" : "Use fill #ffefac")));
    await press("Home");
    assert.ok(await focused(button("Close tool options")));
    await press("End");
    assert.ok(await focused(white));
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
      assert.equal((await white.boundingBox()).y, (await button("Use fill #ffefac").boundingBox()).y);
    } else {
      assert.equal((await white.boundingBox()).x, swatch.x);
    }
    await button("Box").click();
    await options.waitFor({ state: "hidden" });
    assert.equal(await button("Box").getAttribute("aria-pressed"), "true");
    await button("Box").click();
    await button("Use fill #c9e5ff").click();
    await button("Large").click();
    await page.mouse.click(width / 2, 220);
    await page.keyboard.type("Route");
    await press("Enter");
    assert.equal(await options.count(), 0);
    assert.equal(await page.locator(".shape .caption").textContent(), "Route");
    await page.getByText("Saved locally", { exact: true }).waitFor();
    const snapshot = await board();
    const [{ label, width: w, height: h, fill }] = snapshot.nodes;
    assert.deepEqual([label, w, h, fill], ["Route", 224, 128, "#c9e5ff"]);
    await button("Ellipse").click();
    await button("Close tool options").click();
    assert.ok(await focused(button("Ellipse")));
    assert.equal(await button("Ellipse").getAttribute("aria-pressed"), "true");
    await button("Ellipse").click();
    await button("Decision").click();
    assert.equal(await options.getAttribute("aria-label"), "Decision");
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
    await button("Compact toolbar").click();
    await page.locator('[data-layout="full"]').waitFor();
    assert.deepEqual(await board(), snapshot);
    await page.reload();
    await page.locator('[data-layout="full"]').waitFor();
    assert.equal(await page.locator(".shape .caption").textContent(), "Route");
    assert.deepEqual(await board(), snapshot);

    for (const [layout, face] of [["full", "Bookish"], ["compact", "Technical"]]) {
      if (layout === "compact") await button("Compact toolbar").click();
      const title = `Route review · ${layout}`;
      await button("Settings").click();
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

      page.once("dialog", dialog => dialog.accept());
      await button("New board").click();
      await page.locator(".shape").first().waitFor({ state: "hidden" });
      await button("Local drafts").click();
      await page.getByRole("button", { name: new RegExp(title) }).click();
      await page.locator(`.caption[data-typeface="${face}"]`).waitFor();
      assert.equal(await page.locator(".jam").getAttribute("data-layout"), layout);
      assert.deepEqual(await board(), saved);
    }
    await page.close();
  }
});
