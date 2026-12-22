// Run after npm run build. Use a new browser profile and loopback preview for every run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("five consecutive labels at two zooms survive editing, undo and reload", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  const caption = page.locator(".shape .caption");
  const editor = page.getByRole("textbox", { name: "Edit label" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const press = (key) => page.keyboard.press(key);
  const type = (text) => page.keyboard.type(text);
  const labels = [];
  await page.locator(".canvas").waitFor();

  for (const zoom of [100, 80]) {
    if (zoom === 80) await button("Zoom out").click();
    assert.equal(await page.getByTitle("Reset zoom").textContent(), zoom + "%");
    const y = zoom === 100 ? 285 : 660;
    await press("r");
    await page.mouse.click(260, y);
    for (const [index, name] of ["Request", "Validate", "Route", "Worker", "Store"].entries()) {
      if (index === 3) {
        await button("Box").click();
        await page.mouse.move(900, y - 55);
        await page.mouse.down();
        await page.mouse.move(1090, y + 55, { steps: 4 });
        await page.mouse.up();
      }
      if (index === 4) {
        await press("r");
        await page.mouse.click(1250, y);
      }
      // No wait, focus helper, fill or second click between placement and typing.
      await type(name);
      assert.equal(await editor.inputValue(), name);
      labels.push(name);
      await press(index < 2 ? "Control+Enter" : "Enter");
    }
    assert.deepEqual(await caption.allTextContents(), labels);
    assert.equal(await page.evaluate(() => document.activeElement.matches(".canvas")), true);

    await press("Enter");
    assert.deepEqual(await editor.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), ["Store", 0, 5]);
    await press("End");
    await press("Shift+Enter");
    await type("rhvodxl");
    await press("Enter");
    assert.equal(await caption.last().textContent(), "Store\nrhvodxl");
    await press("Control+z");
    assert.deepEqual(await caption.allTextContents(), labels);
    await press("Control+y");
    assert.equal(await caption.last().textContent(), "Store\nrhvodxl");
    await press("Control+z");

    await page.mouse.dblclick(1250, y);
    await type("cancel me");
    await press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.matches(".canvas")), true);
    assert.deepEqual(await caption.allTextContents(), labels);
    await press("Enter");
    // Emulate both ordinary composition and WebKit's 229 key at composition end.
    await editor.evaluate((el) => {
      const key = (options) => el.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", bubbles: true, cancelable: true, ...options,
      }));
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      key({ isComposing: true });
      key({ key: "Escape" });
      key({ ctrlKey: true });
      key({});
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      key({ keyCode: 229 });
    });
    assert.equal(await editor.inputValue(), "Store");
    await press("Escape");
  }

  await press("r");
  await page.mouse.click(345, 795);
  await press("Escape");
  await page.mouse.click(480, 795);
  await page.mouse.click(345, 795);
  await press("Enter");
  await type("Review draft");
  await page.getByRole("textbox", { name: "Board title" }).click();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Board title");
  labels.push("Review draft");
  await page.waitForFunction((expected) => {
    const id = localStorage.getItem("vic-jam:last-board");
    const board = JSON.parse(localStorage.getItem("vic-jam:board:" + id));
    return board?.nodes.at(-1)?.label === expected;
  }, labels.at(-1));
  await page.reload();
  await caption.first().waitFor();
  assert.deepEqual(await caption.allTextContents(), labels);
  assert.equal(await page.locator(".hit").count(), 4);

  await page.setViewportSize({ width: 390, height: 740 });
  await button("Fit board").click();
  await page.locator(".shape").last().click();
  await press("Control+Enter");
  assert.equal(await editor.inputValue(), "");
  await type("Next box");
  await press("Enter");
  assert.equal(await caption.last().textContent(), "Next box");
  assert.equal(await page.locator(".hit").count(), 5);
});
