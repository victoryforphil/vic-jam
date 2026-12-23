// Run from app after npm run build: node test/chains.mjs (or WEBKIT=1 node test/chains.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit } from "playwright-core";
import { preview } from "vite";

async function open(t, width) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = process.env.WEBKIT === "1"
    ? await webkit.launch()
    : await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 850 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  return page;
}

async function saved(page, labels, count) {
  const snapshot = await page.waitForFunction(({ labels, count }) => {
    const id = localStorage.getItem("vic-jam:last-board");
    const board = JSON.parse(localStorage.getItem("vic-jam:board:" + id));
    if (board?.edges.length === count && JSON.stringify(board.nodes.map(n => n.label)) === JSON.stringify(labels)) return board;
  }, { labels, count });
  const board = await snapshot.jsonValue();
  const ids = board.nodes.map(n => n.id);
  for (const edge of board.edges) {
    assert.ok(ids.includes(edge.from) && ids.includes(edge.to));
    assert.notEqual(edge.from, edge.to);
  }
  assert.deepEqual(await page.locator(".shape .caption").allTextContents(), labels);
  assert.equal(await page.locator(".hit").count(), count);
  return board;
}

for (const [width, zoom] of [[1440, 100], [390, 80]]) {
  test(`ten connected steps at ${zoom}%: focus, cancellation, undo, redo and reload`, async t => {
    const page = await open(t, width);
    const { keyboard, mouse } = page;
    if (zoom === 80) await page.getByLabel("Zoom out").click();
    assert.equal(await page.getByTitle("Reset zoom").textContent(), `${zoom}%`);
    await keyboard.press("r");
    await mouse.click(180, 350);
    const labels = ["Start"];
    await keyboard.type(labels[0]);
    const editor = page.getByRole("textbox", { name: "Edit label" });
    for (let i = 1; i <= 10; i++) {
      await keyboard.press(i % 2 ? "Control+Enter" : "Meta+Enter");
      labels.push(`Step ${i}`);
      await keyboard.type(labels.at(-1));
      assert.ok(await editor.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el === document.activeElement && rect.left >= 0 && rect.right <= innerWidth;
      }));
    }
    await keyboard.press("Control+Enter");
    await keyboard.type("Discard");
    await keyboard.press("Escape");
    const chain = await saved(page, labels, 10);
    const restored = await page.locator(".shape.selected").boundingBox();
    assert.ok(restored.x >= 0 && restored.x + restored.width <= width);
    for (const [i, edge] of chain.edges.entries()) {
      assert.deepEqual([edge.from, edge.to, edge.fromSide, edge.toSide],
        [chain.nodes[i].id, chain.nodes[i + 1].id, "right", "left"]);
    }
    await keyboard.press("Control+z");
    await saved(page, labels.slice(0, -1), 9);
    await keyboard.press("Control+y");
    await saved(page, labels, 10);
    await page.reload();
    await page.locator(".shape").first().waitFor();
    await saved(page, labels, 10);
  });
}

test("canceling the next step preserves a mixed label and its section through undo and redo", async t => {
  const page = await open(t, 1280);
  const { keyboard, mouse } = page;
  await keyboard.press("Shift+s");
  await mouse.move(70, 210);
  await mouse.down();
  await mouse.move(1100, 590, { steps: 5 });
  await mouse.up();
  await keyboard.type("Release");
  await keyboard.press("Control+Enter");
  await saved(page, ["Release"], 0);
  await keyboard.press("r");
  await mouse.click(210, 390);
  await keyboard.type("Build");
  await keyboard.press("Control+Enter");
  await keyboard.type("Check ");
  await keyboard.press("Control+b");
  await keyboard.type("API");
  const editor = page.getByRole("textbox", { name: "Edit label" });
  await editor.evaluate(el => {
    const key = options => el.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter", ctrlKey: true, bubbles: true, cancelable: true, ...options,
    }));
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    key({ isComposing: true });
    key({ key: "Escape", ctrlKey: false });
    key({});
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    key({ keyCode: 229 });
  });
  assert.equal(await editor.textContent(), "Check API");
  assert.equal(await page.locator(".hit").count(), 1);
  // ProseMirror treats Enter within 200 ms of compositionend as IME confirmation on Safari.
  if (process.env.WEBKIT === "1") await page.waitForTimeout(220);
  await keyboard.press("Control+Enter");
  await keyboard.type("Discard");
  assert.equal(await page.locator(".hit").count(), 2);
  await keyboard.press("Escape");
  const labels = ["Release", "Build", "Check API"];
  const before = await saved(page, labels, 1);
  const [section, start, source] = before.nodes;
  assert.equal(start.parentId, section.id);
  assert.equal(source.parentId, section.id);
  assert.deepEqual(source.runs, [{ text: "Check " }, { text: "API", marks: ["Bold"] }]);
  assert.equal(await page.locator(".shape.selected [data-format~=Bold]").textContent(), "API");
  await keyboard.press("Control+z");
  await saved(page, labels.slice(0, 2), 0);
  await keyboard.press("Control+y");
  const restored = await saved(page, labels, 1);
  assert.deepEqual(restored.nodes, before.nodes);
  assert.deepEqual(restored.edges, before.edges);
});

test("crowded handle click, canceled drags, decision picker and existing target", async t => {
  const page = await open(t, 1280);
  const { keyboard, mouse } = page;
  async function box(x, label) {
    await keyboard.press("r");
    await mouse.click(x, 300);
    await keyboard.type(label);
    await keyboard.press("Enter");
  }
  async function dragTo(x, y, cancel) {
    await mouse.click(200, 300);
    await page.locator(".port.right").hover();
    const canvas = page.locator(".canvas");
    // A cancel ends only its own pointer's gesture, so read the id that the browser assigns to this press.
    const press = await canvas.evaluateHandle(el => {
      const seen = {};
      el.addEventListener("pointerdown", event => { seen.id = event.pointerId; }, { capture: true, once: true });
      return seen;
    });
    await mouse.down();
    await mouse.move(x, y, { steps: 6 });
    if (cancel === "Escape") await keyboard.press(cancel);
    if (cancel === "pointercancel") {
      const pointerId = await press.evaluate(seen => seen.id);
      const preview = page.locator("path.line.preview");
      await canvas.dispatchEvent(cancel, { pointerId: pointerId + 1 });
      assert.equal(await preview.count(), 1, "an unrelated pointer leaves the drag alone");
      await canvas.dispatchEvent(cancel, { pointerId });
      assert.equal(await preview.count(), 0, "the dragging pointer cancels before release");
    }
    await mouse.up();
  }
  // The proposed box clips the blocker without covering its center.
  await box(602, "Busy");
  await box(200, "Start");
  await page.locator(".port.right").click();
  await keyboard.type("Review");
  await keyboard.press("Enter");
  const labels = ["Busy", "Start", "Review"];
  const { nodes: [busy, start, review] } = await saved(page, labels, 1);
  assert.ok(review.x > start.x + start.width && review.y >= busy.y + busy.height);
  await keyboard.press("Control+z");
  await saved(page, labels.slice(0, 2), 0);
  await mouse.click(200, 300);
  await page.locator(".port.bottom").click();
  await keyboard.press("Escape");
  await saved(page, labels.slice(0, 2), 0);
  await keyboard.press("Control+y");
  for (const cancel of ["Escape", "pointercancel", "source", "picker"]) {
    if (cancel === "source") await dragTo(200, 300);
    else await dragTo(680, 560, cancel);
    if (cancel === "picker") {
      await page.locator(".picker").waitFor();
      await keyboard.press("Escape");
    }
    assert.equal(await page.locator(".picker,.snap,.target").count(), 0);
    await saved(page, labels, 1);
  }
  await dragTo(680, 560);
  await page.getByLabel("Add Decision").click();
  await keyboard.type("Approved?");
  await keyboard.press("Enter");
  labels.push("Approved?");
  const decision = await saved(page, labels, 2);
  assert.equal(decision.nodes.at(-1).type, "diamond");
  assert.equal(decision.edges.at(-1).to, decision.nodes.at(-1).id);
  await page.locator(".port.right").click();
  await keyboard.type("Publish");
  await keyboard.press("Enter");
  const continued = await saved(page, [...labels, "Publish"], 3);
  assert.equal(continued.nodes.at(-1).type, "box");
  await keyboard.press("Control+z");
  await saved(page, labels, 2);
  for (let i = 0; i < 2; i++) await dragTo(525, 300);
  const connected = await saved(page, labels, 3);
  assert.equal(connected.edges.at(-1).to, busy.id);
  await keyboard.press("Control+z");
  await saved(page, labels, 2);
  await page.reload();
  await page.locator(".shape").first().waitFor();
  await saved(page, labels, 2);
});
