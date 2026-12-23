// Run after npm run build. Use a new browser profile and loopback preview for every run.
// Clipboard events here are synthetic and carry their own data, so the machine's clipboard is never read or replaced.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

async function openBoard(t) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  return page;
}

// A clipboard shortcut goes to selectable highlighted text before it goes to focus. Aim the same way.
function clipboardEvent(page, type, image) {
  return page.evaluate(([type, image]) => {
    const anchor = document.getSelection().anchorNode;
    const marked = anchor instanceof Element ? anchor : anchor?.parentElement;
    const target = marked && getComputedStyle(marked).userSelect !== "none" ? marked : document.activeElement;
    if (type === "copy" || image) window.testClipboard = new DataTransfer();
    if (image) {
      const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), c => c.charCodeAt(0));
      window.testClipboard.items.add(new File([bytes], "synthetic.png", { type: "image/png" }));
    }
    target.dispatchEvent(new ClipboardEvent(type, { clipboardData: window.testClipboard, bubbles: true, cancelable: true }));
  }, [type, image]);
}

const count = page => page.locator(".shape").count();
const box = { x: 900, y: 700 }, blank = { x: 1200, y: 880 };

async function placeBox(page) {
  await page.keyboard.press("r");
  await page.mouse.click(box.x, box.y);
  await page.keyboard.type("Box");
  await page.keyboard.press("Escape");
}

async function copyAndPasteTwice(page) {
  // Placing other items can pan the board, so find a box again. The last one is on top.
  await page.locator(".shape.box").last().click();
  for (let round = 0; round < 3; round++) {
    const before = await count(page);
    await clipboardEvent(page, "copy");
    await clipboardEvent(page, "paste");
    await clipboardEvent(page, "paste");
    assert.equal(await count(page), before + 2, `round ${round}`);
  }
}

test("copy and paste keep working after typing in a code block", async t => {
  const page = await openBoard(t);
  await placeBox(page);
  await page.mouse.click(300, 200, { button: "right" });
  await page.getByRole("menuitem", { name: /Code editor/ }).click();
  const code = page.locator(".cm-content");
  await code.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("const answer = 42");
  for (const leave of [() => page.mouse.click(blank.x, blank.y), () => page.keyboard.press("Escape")]) {
    await page.locator(".shape.code").dblclick();
    await code.and(page.locator(":focus")).waitFor();
    await leave();
    await copyAndPasteTwice(page);
    assert.equal(await code.first().textContent(), "const answer = 42");
  }
  const before = await count(page);
  await clipboardEvent(page, "paste", true);
  await page.waitForFunction(count => document.querySelectorAll(".shape").length === count + 1, before);
});

test("copy and paste return to the board after selecting notes text", async t => {
  const page = await openBoard(t);
  await placeBox(page);
  await page.keyboard.press("Shift+S");
  await page.mouse.click(300, 200);
  await page.keyboard.type("Section");
  await page.keyboard.press("Enter");
  await page.locator(".section .note-tab").click();
  const notes = page.locator(".notes [contenteditable=true]").first();
  await notes.click();
  await page.keyboard.type("synthetic note words");
  await notes.selectText();
  const written = await notes.textContent();
  await copyAndPasteTwice(page);
  assert.equal(await notes.textContent(), written);
});
