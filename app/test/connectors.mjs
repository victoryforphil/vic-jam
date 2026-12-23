// Run from app after npm run build: node test/connectors.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

async function openBrowser(t) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  return { browser, url: server.resolvedUrls.local[0] };
}

async function pathPoint(line, fraction) {
  return line.evaluate((el, fraction) => {
    const p = el.getPointAtLength(el.getTotalLength() * fraction).matrixTransform(el.getScreenCTM());
    return [p.x, p.y];
  }, fraction);
}

async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return [x + width / 2, y + height / 2];
}

async function drag(mouse, [x, y], [toX, toY]) {
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(toX, toY, { steps: 4 });
}

async function openPage(browser, width = 1200) {
  const page = await browser.newPage({ viewport: { width, height: 850 } });
  page.setDefaultTimeout(5000);
  return page;
}

test("reconnect either end without losing direction, label or undo history", async t => {
  const { browser, url } = await openBrowser(t);
  const page = await openPage(browser);
  await page.goto(url);
  await page.locator(".canvas").waitFor();
  const { mouse, keyboard } = page;
  const shapes = page.locator(".shape");
  const line = page.locator(".line");
  const label = page.locator(".edge-label");
  const ends = page.locator(".end");
  async function side(index, right) {
    const { x, y, width, height } = await shapes.nth(index).boundingBox();
    return [x + (right ? width : 0), y + height / 2];
  }
  async function attached(from, to) {
    const points = [await pathPoint(line, 0), await pathPoint(line, 1)];
    const expected = [await side(from, true), await side(to, false)];
    for (const [i, [x, y]] of points.entries()) {
      assert.ok(Math.hypot(x - expected[i][0], y - expected[i][1]) < 1, JSON.stringify({ points, expected }));
    }
    assert.equal(await label.textContent(), "Accepted");
  }
  for (const [x, y, name] of [[250, 250, "Intake"], [900, 250, "Archive"], [250, 530, "Review"], [900, 530, "Publish"]]) {
    await keyboard.press("r");
    await mouse.click(x, y);
    await keyboard.type(name);
    await keyboard.press("Enter");
  }
  await keyboard.press("l");
  await drag(mouse, await side(0, true), await side(1, false));
  await mouse.up();
  await mouse.dblclick(...await pathPoint(line, 0.5));
  await label.locator(".ProseMirror-focused").waitFor();
  await keyboard.type("Accepted");
  await keyboard.press("Enter");
  assert.equal(await shapes.count(), 4);
  await attached(0, 1);
  const actions = page.getByRole("menu", { name: "Connector actions" });
  await mouse.click(...await pathPoint(line, 0.2), { button: "right" });
  await actions.getByRole("menuitem", { name: "Make bent" }).click();
  await mouse.click(...await center(ends.first()), { button: "right" });
  await actions.waitFor();
  await keyboard.press("Escape");
  await mouse.click(600, 400);
  await label.click({ button: "right" });
  await actions.waitFor();
  await keyboard.press("Escape");
  await keyboard.press("Shift+F10");
  await actions.waitFor();
  await keyboard.press("Escape");
  const original = await line.getAttribute("d");
  for (const cancel of ["Escape", "pointercancel", "empty", "unchanged"]) {
    const start = await center(ends.first());
    await drag(mouse, start, await side(2, true));
    await attached(2, 1);
    assert.equal(await page.locator(".target").textContent(), "Review");
    if (cancel === "Escape") await keyboard.press("Escape");
    // Chromium's mouse has pointer ID 1; a cancellation must match the captured pointer.
    if (cancel === "pointercancel") await page.locator(".canvas").dispatchEvent("pointercancel", { pointerId: 1 });
    if (cancel === "empty") await mouse.move(530, 600);
    if (cancel === "unchanged") await mouse.move(...start);
    await mouse.up();
    assert.equal(await line.getAttribute("d"), original, cancel);
    assert.equal(await ends.count(), 2);
    assert.equal(await page.locator(".target,.picker,.snap").count(), 0);
  }
  await keyboard.press("Control+z");
  assert.doesNotMatch(await line.getAttribute("d"), /[HV]/);
  await keyboard.press("Control+y");
  await mouse.click(600, 400);
  await label.click();
  await page.getByRole("button", { name: "Straight", exact: true }).click();
  assert.doesNotMatch(await line.getAttribute("d"), /[HV]/);
  await page.getByRole("button", { name: "Bent", exact: true }).click();
  assert.equal(await line.getAttribute("d"), original);
  await drag(mouse, await center(ends.first()), await side(2, true));
  await mouse.up();
  await attached(2, 1);
  await drag(mouse, await center(ends.last()), await side(3, false));
  await mouse.up();
  await attached(2, 3);
  await shapes.last().click();
  await keyboard.press("Delete");
  assert.equal(await line.count(), 0);
  await keyboard.press("Control+z");
  await attached(2, 3);
  for (const index of [2, 3]) {
    if (index === 3) await page.getByRole("button", { name: "Zoom out" }).click();
    const box = await shapes.nth(index).boundingBox();
    await drag(mouse, [box.x + 40, box.y + 40], [box.x + 60, box.y + 75]);
    await mouse.up();
    await attached(2, 3);
    const [x, y] = await center(page.locator(".resize-handle.se"));
    await drag(mouse, [x, y], [x + 30, y + 20]);
    await mouse.up();
    const changed = await shapes.nth(index).boundingBox();
    assert.ok(changed.x > box.x && changed.y > box.y && changed.width > box.width && changed.height > box.height);
    await attached(2, 3);
  }
  await page.getByText("Saved locally", { exact: true }).waitFor();
  await page.reload();
  await label.waitFor();
  await attached(2, 3);
  assert.match(await line.getAttribute("d"), /[HV]/);

  const narrow = await openPage(browser, 390);
  await narrow.goto(url);
  await narrow.locator(".canvas").waitFor();
  await narrow.keyboard.press("r");
  await narrow.mouse.click(195, 215);
  for (const name of ["Intake", "Review", "Publish"]) {
    if (name !== "Intake") await narrow.locator(".port.bottom").click();
    await narrow.keyboard.type(name);
    await narrow.keyboard.press("Enter");
  }
  const firstLine = narrow.locator(".line").first();
  await narrow.mouse.dblclick(...await pathPoint(firstLine, 0.5));
  const narrowLabel = narrow.locator(".edge-label");
  await narrowLabel.locator(".ProseMirror-focused").waitFor();
  await narrow.keyboard.type("Submit");
  await narrow.keyboard.press("Enter");
  assert.equal(await narrowLabel.textContent(), "Submit");
  assert.equal(await narrow.locator(".shape").count(), 3, "only deliberate port clicks add shapes");
  await narrow.locator(".shape").nth(1).click();
  const item = await narrow.locator(".shape").nth(1).boundingBox();
  const palette = await narrow.locator(".colors").boundingBox();
  assert.ok(palette.y + palette.height < item.y, "the palette stays by its item, even over a connector label");
});

const fixture = {
  formatVersion: 1, id: "line-labels", title: "Line labels", revision: 1, nodes: [],
  edges: [
    { id: "plain", from: { x: 300, y: 240 }, to: { x: 850, y: 240 }, route: "straight", endMarker: "none", label: "" },
    { id: "routed", from: { x: 300, y: 410 }, to: { x: 850, y: 580 }, route: "bent", label: "" },
  ],
};

test("double-click labels a bare line or a routed arrow without adding a box", async t => {
  const { browser, url } = await openBrowser(t);
  const page = await openPage(browser);
  await page.clock.install();
  await page.addInitScript(board => {
    localStorage.setItem("vic-jam:board:" + board.id, JSON.stringify(board));
    localStorage.setItem("vic-jam:last-board", board.id);
  }, fixture);
  await page.goto(url);
  const { mouse, keyboard } = page;
  const plain = page.locator('[data-item="plain"] .line');
  const routed = page.locator('[data-item="routed"] .line');
  const label = id => page.locator(`.edge-label[data-item="${id}"]`);
  const editor = page.locator(".edge-label .ProseMirror-focused");
  const bend = page.locator(".bend-dot");
  const shapes = page.locator(".shape");

  const automatic = await plain.getAttribute("d");
  await mouse.dblclick(...await pathPoint(plain, 0.5));
  await editor.fill("Queue");
  await keyboard.press("Enter");
  assert.equal(await label("plain").textContent(), "Queue");
  assert.equal(await shapes.count(), 0);

  await label("plain").dblclick();
  await editor.fill("Discard");
  await keyboard.press("Escape");
  assert.equal(await label("plain").textContent(), "Queue");

  for (const reset of ["shortcut", "menu"]) {
    const [x, y] = await center(bend);
    await drag(mouse, [x, y], [x, y + 70]);
    await mouse.up();
    const bowed = await plain.getAttribute("d");
    assert.notEqual(bowed, automatic);
    await mouse.dblclick(...await center(bend));
    await editor.waitFor();
    await keyboard.press("Escape");
    assert.equal(await plain.getAttribute("d"), bowed, "double-clicking the handle does not reset the bend");

    if (reset === "shortcut") await keyboard.press("Shift+r");
    else {
      await mouse.click(...await center(bend), { button: "right" });
      await page.getByRole("menuitem", { name: "Reset route" }).click();
    }
    assert.equal(await plain.getAttribute("d"), automatic);
  }

  const stroke = await pathPoint(routed, 0.25);
  await mouse.dblclick(...stroke);
  await editor.fill("Discard");
  await keyboard.press("Escape");
  assert.equal(await label("routed").count(), 0);

  await mouse.click(...stroke);
  await page.getByRole("toolbar", { name: "Connector", exact: true }).waitFor();
  assert.equal(await editor.count(), 0, "single click selects without editing");
  const [x, y] = await center(bend);
  await mouse.dblclick(x + 10, y);
  await editor.fill("Dispatch");
  await keyboard.press("Enter");
  assert.equal(await label("routed").textContent(), "Dispatch");
  await page.getByText("Saved locally", { exact: true }).waitFor();
  await page.clock.fastForward(600);
  assert.equal(await shapes.count(), 0, "label editing never queues a box placement");

  await mouse.dblclick(1050, 350);
  await page.locator(".shape.box .ProseMirror-focused").waitFor();
  assert.equal(await shapes.count(), 1, "a deliberate empty-canvas double-click still places a box");
});

test("double-clicking a review connector or empty canvas stays read-only", async t => {
  const { browser, url } = await openBrowser(t);
  const page = await openPage(browser);
  const board = { ...fixture, edges: [fixture.edges[0], { ...fixture.edges[1], label: "Dispatch" }] };
  await page.route(`**/api/boards/${board.id}/viewer`, route => route.fulfill({ json: { board } }));
  await page.goto(`${url}#view=${board.id}.${"0".repeat(64)}`);
  const line = page.locator('[data-item="plain"] .line');
  const label = page.locator(".edge-label");
  await label.waitFor();
  await page.mouse.dblclick(...await pathPoint(line, 0.5));
  await page.mouse.dblclick(...await center(label));
  await page.mouse.dblclick(1050, 350);
  assert.equal(await page.locator(".label-editor, .shape, .bend").count(), 0);
  assert.equal(await label.textContent(), "Dispatch");
});
