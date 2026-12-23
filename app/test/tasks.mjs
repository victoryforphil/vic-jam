// Run after npm run build. Uses a new browser profile and loopback preview.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("a task box grows while typed, then checks in place with one undo step", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector(".canvas:focus");
  const press = key => page.keyboard.press(key), type = text => page.keyboard.type(text);
  const shape = page.locator(".shape.text");
  const height = () => shape.evaluate(el => el.offsetHeight);
  const place = () => shape.evaluate(el => el.style.transform);

  await press("t");
  await page.mouse.click(300, 600);
  await type("# Lift");
  for (const line of ["- [ ] one", "- [x] two", "three", "four", "five"]) {
    await press("Enter");
    // Enter on an empty task ends the list, so the first task starts from the paragraph under the heading.
    await type(line);
  }
  const editor = page.getByRole("textbox", { name: "Edit canvas text" });
  const typed = await height();
  assert.ok(typed >= await editor.evaluate(el => el.offsetHeight), "the outline holds every line");
  const caret = await page.evaluate(() => [getSelection().getRangeAt(0).getBoundingClientRect().bottom, innerHeight - 118]);
  assert.ok(caret[0] <= caret[1] + 1, "the caret stays above the dock");
  await press("Control+Enter");
  assert.equal(await height(), typed);

  const boxes = shape.getByRole("checkbox");
  const states = () => boxes.evaluateAll(all => all.map(box => box.getAttribute("aria-checked") === "true"));
  assert.deepEqual(await states(), [false, true, false, false, false]);
  const at = await place(), box = await boxes.first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 60, { steps: 4 });
  await page.mouse.up();
  assert.equal(await place(), at, "a drag from the box moves nothing");
  await boxes.first().click();
  assert.deepEqual(await states(), [true, true, false, false, false]);
  await press("Control+z");
  assert.deepEqual(await states(), [false, true, false, false, false]);
  await press("Control+Shift+z");
  await boxes.nth(1).focus();
  await press("Space");
  assert.deepEqual(await states(), [true, false, false, false, false]);
  await press("Control+z");
  assert.deepEqual(await states(), [true, true, false, false, false]);

  // Escape returns the saved size.
  await shape.evaluate(el => el.focus());
  await press("Enter");
  await press("Control+End");
  await press("Enter");
  await type("more");
  assert.ok(await height() > typed);
  await press("Escape");
  assert.equal(await height(), typed);
});
