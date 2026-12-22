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
    await page.locator(".compact-tools :popover-open:focus").waitFor();
    await press("Escape");
    await options.waitFor({ state: "hidden" });
    assert.ok(await focused(button("Box")));
    assert.equal(await button("Box").getAttribute("aria-pressed"), "true");

    await button("Box").click();
    await page.locator(".compact-tools :popover-open:focus").waitFor();
    const controls = await options.boundingBox();
    assert.ok(controls.x >= 0 && controls.x + controls.width <= width);
    const dock = await page.locator(".compact-tools").boundingBox();
    assert.ok(Math.abs(controls.x + controls.width / 2 - dock.x - dock.width / 2) < 1);
    assert.equal(dock.y - controls.y - controls.height, 8);
    const swatch = await button("Use fill #c9e5ff").boundingBox();
    const size = await button("Large").boundingBox();
    if (width === 390) {
      assert.ok(swatch.width >= 40 && swatch.height >= 40 && size.height >= 40);
      assert.ok(size.y >= swatch.y + swatch.height);
    } else {
      assert.ok(Math.abs(size.y - swatch.y) < 2);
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
    await button("Straight").click();
    assert.equal(await button("Straight connector").getAttribute("aria-pressed"), "true");
    assert.equal(await options.count(), 0);
    await button("Compact toolbar").click();
    await page.locator('[data-layout="full"]').waitFor();
    assert.deepEqual(await board(), snapshot);
    await page.reload();
    await page.locator('[data-layout="full"]').waitFor();
    assert.equal(await page.locator(".shape .caption").textContent(), "Route");
    assert.deepEqual(await board(), snapshot);
    await page.close();
  }
});
