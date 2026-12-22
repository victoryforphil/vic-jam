// Run from app after npm run build: node test/connectors.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("reconnect either end without losing direction, label or undo history", async (t) => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  const { mouse, keyboard } = page;
  const shapes = page.locator(".shape");
  const line = page.locator(".line");
  const label = page.locator(".edge-label");
  const ends = page.locator(".end");
  async function drag(x, y, toX, toY) {
    await mouse.move(x, y);
    await mouse.down();
    await mouse.move(toX, toY, { steps: 4 });
  }
  async function attached(from, to) {
    const a = await shapes.nth(from).boundingBox();
    const b = await shapes.nth(to).boundingBox();
    const points = await line.evaluate(el => [0, el.getTotalLength()].map(length => {
      const p = el.getPointAtLength(length).matrixTransform(el.getScreenCTM());
      return [p.x, p.y];
    }));
    const expected = [[a.x + a.width, a.y + a.height / 2], [b.x, b.y + b.height / 2]];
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
  await drag(330, 250, 821, 250);
  await mouse.up();
  await mouse.dblclick(575, 250);
  await keyboard.type("Accepted");
  await keyboard.press("Enter");
  await attached(0, 1);
  const actions = page.getByRole("menu", { name: "Connector actions" });
  await mouse.click(440, 250, { button: "right" });
  await actions.getByRole("menuitem", { name: "Make bent" }).click();
  await mouse.click(334, 250, { button: "right" });
  await actions.waitFor();
  await keyboard.press("Escape");
  await label.click({ button: "right" });
  await actions.waitFor();
  await keyboard.press("Escape");
  await keyboard.press("Shift+F10");
  await actions.waitFor();
  await keyboard.press("Escape");
  const original = await line.getAttribute("d");
  for (const cancel of ["Escape", "pointercancel", "empty", "unchanged"]) {
    await drag(334, 250, 330, 530);
    await attached(2, 1);
    assert.equal(await page.locator(".target").textContent(), "Review");
    if (cancel === "Escape") await keyboard.press("Escape");
    if (cancel === "pointercancel") await page.locator(".canvas").dispatchEvent("pointercancel");
    if (cancel === "empty") await mouse.move(530, 600);
    if (cancel === "unchanged") await mouse.move(325, 250);
    await mouse.up();
    assert.equal(await line.getAttribute("d"), original);
    assert.equal(await ends.count(), 2);
    assert.equal(await page.locator(".target,.picker,.snap").count(), 0);
  }
  await keyboard.press("Control+z");
  assert.doesNotMatch(await line.getAttribute("d"), /[HV]/);
  await keyboard.press("Control+y");
  await label.click();
  await page.getByRole("button", { name: "Straight", exact: true }).click();
  assert.doesNotMatch(await line.getAttribute("d"), /[HV]/);
  await page.getByRole("button", { name: "Bent", exact: true }).click();
  assert.equal(await line.getAttribute("d"), original);
  await drag(334, 250, 330, 530);
  await mouse.up();
  await attached(2, 1);
  await drag(816, 250, 820, 530);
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
    await drag(box.x + 40, box.y + 40, box.x + 60, box.y + 75);
    await mouse.up();
    await attached(2, 3);
    const grip = await page.locator(".resize-handle.se").boundingBox();
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    await drag(x, y, x + 30, y + 20);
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

  const narrow = await browser.newPage({ viewport: { width: 390, height: 844 } });
  narrow.setDefaultTimeout(5000);
  await narrow.goto(server.resolvedUrls.local[0]);
  await narrow.locator(".canvas").waitFor();
  await narrow.keyboard.press("r");
  await narrow.mouse.click(195, 215);
  for (const name of ["Intake", "Review", "Publish"]) {
    if (name !== "Intake") await narrow.locator(".port.bottom").click();
    await narrow.keyboard.type(name);
    await narrow.keyboard.press("Enter");
  }
  await narrow.mouse.dblclick(195, 311);
  await narrow.keyboard.type("Submit");
  await narrow.keyboard.press("Enter");
  await narrow.locator(".shape").nth(1).click();
  const incoming = await narrow.locator(".edge-label").boundingBox();
  const palette = await narrow.locator(".colors").boundingBox();
  assert.ok(palette.y > incoming.y + incoming.height && palette.y + palette.height < 730);
  await narrow.keyboard.press("Escape");
  await narrow.mouse.dblclick(195, 503);
  await narrow.keyboard.type("Approve");
  await narrow.keyboard.press("Enter");
  await narrow.locator(".shape").nth(1).click();
  const docked = await narrow.locator(".colors").boundingBox();
  assert.ok(docked.y + docked.height < incoming.y);
});
