// Run after npm run build. Use a new browser profile and loopback preview for every run.
// Clipboard events here are synthetic and carry their own data, so the machine's clipboard is never read or replaced.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright-core";
import { preview } from "vite";

async function openBoard(t) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = process.env.BROWSER === "webkit" ? await webkit.launch() :
    await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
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

test("middle-button pans suppress primary paste without swallowing intentional paste", async t => {
  const page = await openBoard(t);
  await placeBox(page);
  const shape = page.locator(".shape.box");
  const canvas = page.locator(".canvas");
  const camera = () => page.locator(".world").evaluate(el => el.style.transform);

  await page.evaluate(() => {
    const canvas = document.querySelector(".canvas");
    canvas.addEventListener("pointerdown", event => {
      if (event.button === 1) window.middlePointer = event.pointerId;
    }, true);
    function paste(text) {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }
    // Model the Linux PRIMARY default without reading or replacing either system clipboard.
    for (const type of ["mouseup", "auxclick"]) window.addEventListener(type, event => {
      if (event.button === 1 && !event.defaultPrevented && document.activeElement === canvas) paste("https://primary.example/");
    });
    window.addEventListener("keydown", event => {
      if (event.key === "v" && event.ctrlKey && document.activeElement === canvas) {
        event.preventDefault();
        paste("https://keyboard-paste.example/");
      }
    });
    Object.defineProperty(navigator, "clipboard", { value: { readText: async () => "https://menu-paste.example/" } });
  });

  for (const surface of ["canvas", "object"]) {
    for (const gesture of ["click", "drag", "cancel"]) {
      const rect = await shape.boundingBox();
      const { x, y } = surface === "canvas" ? blank : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      const before = await camera();
      await page.mouse.move(x, y);
      await page.mouse.down({ button: "middle" });
      if (gesture !== "click") await page.mouse.move(x - 45, y - 30);
      if (gesture === "cancel") {
        const stoppedAt = await camera();
        const canceledRelease = await canvas.evaluate(el => {
          // Cancel the active mouse pointer before its compatibility release events.
          el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.middlePointer, bubbles: true }));
          return !el.dispatchEvent(new MouseEvent("mouseup", { button: 1, bubbles: true, cancelable: true }));
        });
        assert.ok(canceledRelease, `${surface} canceled pan left the mouseup default enabled`);
        await page.mouse.move(x - 65, y - 40);
        assert.equal(await camera(), stoppedAt, `${surface} pan continued after cancellation`);
      }
      await page.mouse.up({ button: "middle" });
      assert.equal(await count(page), 1, `${surface} ${gesture} inserted a board item`);
      if (gesture === "drag") assert.notEqual(await camera(), before, `${surface} drag did not pan`);
    }
  }

  await shape.focus();
  await page.keyboard.press("Enter");
  const label = page.locator(".label-editor [contenteditable=true]");
  await label.waitFor();
  await label.evaluate(el => {
    window.editorRelease = [];
    for (const type of ["pointerup", "mouseup", "auxclick"]) el.addEventListener(type, event => {
      if (event.button === 1) window.editorRelease.push([type, event.defaultPrevented]);
    });
  });
  await label.click({ button: "middle" });
  const release = await page.evaluate(() => window.editorRelease);
  assert.ok(release.some(([type]) => type === "pointerup"));
  assert.deepEqual(release.filter(([, prevented]) => prevented), []);
  await page.keyboard.press("Escape");

  await page.mouse.click(blank.x, blank.y, { button: "middle" });
  await page.keyboard.press("Control+v");
  await page.getByRole("group", { name: "keyboard-paste.example", exact: true }).waitFor();
  const menuAt = { x: 1150, y: 420 };
  await page.mouse.click(menuAt.x, menuAt.y, { button: "middle" });
  await page.mouse.click(menuAt.x, menuAt.y, { button: "right" });
  await page.getByRole("menuitem", { name: /^Paste\b/ }).click();
  await page.getByRole("group", { name: "menu-paste.example", exact: true }).waitFor();
  assert.equal(await count(page), 3);
});
