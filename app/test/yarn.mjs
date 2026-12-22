// Run from app after npm run build: node test/yarn.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const fixture = JSON.parse(readFileSync(new URL("yarn-board.json", import.meta.url), "utf8"));
const close = (a, b, by = 1) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= by, JSON.stringify({ a, b }));

test("yarn: pin, dock, move, recolor, swing, settle and stay still on request", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  const { mouse, keyboard } = page;

  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));
  const edges = async () => (await saved()).edges;
  const settled = () => page.getByText("Saved locally", { exact: true }).waitFor();
  const pin = (id, end) => page.locator(`.yarns g[data-item="${id}"] .yarn-pin`).nth(end);
  async function center(locator) {
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  const pinAt = (id, end) => center(pin(id, end).locator(".pin-hit"));
  const art = () => page.locator("[data-yarn-art] path:nth-child(3)").first().getAttribute("d");
  async function drag(from, to, up = true) {
    await mouse.move(from.x, from.y);
    await mouse.down();
    await mouse.move(to.x, to.y, { steps: 5 });
    if (up) await mouse.up();
  }

  for (const [x, y, name] of [[260, 300, "Keeper"], [900, 300, "Skiff"], [260, 600, "Ticket"]]) {
    await keyboard.press("r");
    await mouse.click(x, y);
    await keyboard.type(name);
    await keyboard.press("Enter");
  }
  await keyboard.press("Escape");

  // A free pin at the start, a docked one at the end.
  await keyboard.press("y");
  assert.equal(await page.getByRole("button", { name: "Yarn connector", exact: true }).getAttribute("aria-pressed"), "true");
  await drag({ x: 220, y: 270 }, { x: 818, y: 300 });
  await settled();
  let [thread] = await edges();
  assert.equal(thread.route, "yarn");
  assert.equal(thread.color, undefined);
  assert.deepEqual([thread.toSide, thread.toPin], ["left", undefined]);
  assert.ok(Math.abs(thread.fromPin.x - (220 - 176) / 168) < 0.01 && Math.abs(thread.fromPin.y - (270 - 252) / 96) < 0.01);
  const id = thread.id;
  close(await pinAt(id, 0), { x: 220, y: 270 });
  close(await pinAt(id, 1), { x: 816, y: 300 });

  // Tool and status return to normal, and the thread is selected with yarn controls.
  await page.getByRole("button", { name: "Yarn color #4f7d5b" }).click();
  await settled();
  assert.equal((await edges())[0].color, "#4f7d5b");
  assert.equal(await page.locator("[data-yarn-art] path:nth-child(3)").getAttribute("stroke"), "#4f7d5b");
  await keyboard.press("Control+z");
  await settled();
  assert.equal((await edges())[0].color, undefined);

  // Moving a shape swings the belly without touching the document, then stops for good.
  await drag({ x: 300, y: 330 }, { x: 380, y: 400 }, false);
  const revision = (await saved()).revision;
  const first = await art();
  await page.waitForTimeout(60);
  assert.notEqual(await art(), first);
  assert.equal((await saved()).revision, revision);
  await mouse.up();
  await settled();
  assert.equal((await saved()).revision, revision + 1);
  close(await pinAt(id, 0), { x: 300, y: 340 }, 1.5);
  await page.waitForTimeout(4200);
  const rest = await art();
  assert.equal(await page.locator(".hit[data-yarn]").getAttribute("d"), rest);
  const frames = await page.evaluate(() => new Promise(resolve => {
    const real = window.requestAnimationFrame;
    let count = 0;
    window.requestAnimationFrame = callback => { count++; return real(callback); };
    setTimeout(() => { window.requestAnimationFrame = real; resolve(count); }, 400);
  }));
  assert.equal(frames, 0);
  assert.equal((await saved()).revision, revision + 1);

  // Resize keeps the relative spot.
  await keyboard.press("Escape");
  await mouse.click(420, 430);
  const grip = await center(page.locator(".resize"));
  await drag(grip, { x: grip.x + 100, y: grip.y + 60 });
  await settled();
  const box = (await saved()).nodes[0];
  assert.deepEqual((await edges())[0].fromPin, thread.fromPin);
  const shape = await page.locator(".shape").first().boundingBox();
  close(await pinAt(id, 0), { x: shape.x + shape.width * thread.fromPin.x, y: shape.y + shape.height * thread.fromPin.y }, 1.5);
  assert.ok(box.width > 260);

  // Grab a pin with nothing selected. Move it within its shape, then onto another shape's port.
  await keyboard.press("Escape");
  await drag(await pinAt(id, 1), { x: 940, y: 325 });
  await settled();
  [thread] = await edges();
  assert.ok(thread.toPin.x > 0.7 && thread.toPin.y > 0.7);
  const before = JSON.stringify(thread);
  await drag(await pinAt(id, 1), { x: 640, y: 760 }, false);
  await keyboard.press("Escape");
  await mouse.up();
  await drag(await pinAt(id, 1), { x: 640, y: 760 });
  await mouse.click((await pinAt(id, 1)).x, (await pinAt(id, 1)).y);
  assert.equal(JSON.stringify((await edges())[0]), before);
  await drag(await pinAt(id, 1), { x: 344, y: 600 });
  await settled();
  const nodes = (await saved()).nodes;
  assert.deepEqual([(await edges())[0].to, (await edges())[0].toSide, (await edges())[0].toPin], [nodes[2].id, "right", undefined]);
  await keyboard.press("Control+z");
  await settled();
  assert.equal(JSON.stringify((await edges())[0]), before);
  await keyboard.press("Control+y");
  await settled();
  await keyboard.press("Control+z");
  await settled();

  // Pins never intercept text editing on the shape beneath them.
  await mouse.dblclick(900, 285);
  await page.locator(".label-editor").waitFor();
  const cover = await pinAt(id, 1).catch(() => ({ x: 940, y: 325 }));
  await mouse.click(cover.x, cover.y);
  assert.equal(await page.locator(".yarn-pin .pin-hit").count(), await page.locator(".label-editor").count() ? 0 : 2);
  await keyboard.press("Escape");

  // Ordinary routes drop the yarn fields and return to plain docked arrows.
  await page.reload();
  await page.locator("[data-yarn-art]").waitFor();
  assert.equal(JSON.stringify((await edges())[0]), before);
  const at = await pinAt(id, 0);
  await mouse.click(at.x, at.y);
  await page.getByRole("button", { name: "Bent", exact: true }).click();
  await settled();
  assert.deepEqual(Object.keys((await edges())[0]), ["id", "from", "to", "fromSide", "toSide", "route", "label"]);
  assert.equal(await page.locator(".yarns").count(), 0);
  assert.equal(await page.locator(".line").getAttribute("marker-end"), "url(#ring-arrow)");
  await page.getByRole("button", { name: "Straight", exact: true }).click();
  await page.getByRole("button", { name: "Yarn", exact: true }).click();
  await settled();
  assert.equal((await edges())[0].route, "yarn");

  // The preference is personal: it persists, stops motion at once and never enters the board.
  await page.locator(".settings-trigger").evaluate(button => button.click());
  await page.getByRole("switch", { name: "Yarn physics" }).click({ force: true });
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.reload();
  await page.locator("[data-yarn-art]").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("vic-jam:yarn-physics")), "off");
  assert.doesNotMatch(JSON.stringify(await saved()), /physics|swing/);
  async function motionless(target) {
    const b = await target.locator(".shape").nth(1).boundingBox();
    await target.mouse.move(b.x + 20, b.y + 20);
    await target.mouse.down();
    await target.mouse.move(b.x + 90, b.y + 80, { steps: 3 });
    const read = () => target.locator("[data-yarn-art] path:nth-child(3)").first().getAttribute("d");
    const now = await read();
    await target.waitForTimeout(80);
    assert.equal(await read(), now);
    assert.equal(await target.locator(".hit[data-yarn]").first().getAttribute("d"), now);
    await target.mouse.up();
  }
  await motionless(page);

  const calm = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
  calm.setDefaultTimeout(5000);
  await calm.addInitScript(board => {
    if (localStorage.getItem("vic-jam:last-board")) return;
    localStorage.setItem("vic-jam:board:" + board.id, JSON.stringify(board));
    localStorage.setItem("vic-jam:last-board", board.id);
  }, fixture);
  await calm.goto(server.resolvedUrls.local[0]);
  await calm.locator("[data-yarn-art]").first().waitFor();
  assert.equal(await calm.locator("[data-yarn-art]").count(), 5);
  assert.equal(await calm.locator(".yarn-pin").count(), 10);
  await motionless(calm);

  // Every tool stays on screen on a phone, in the familiar order.
  await calm.setViewportSize({ width: 360, height: 740 });
  const bar = await calm.locator(".compact-tools").boundingBox();
  assert.ok(bar.x >= 0 && bar.x + bar.width <= 360, JSON.stringify(bar));
  assert.deepEqual(await calm.locator(".compact-tools .iu-toolbar-group > button").evaluateAll(all => all.map(b => b.getAttribute("aria-keyshortcuts"))),
    ["V", "H", "R", "O", "D", "X", "L", "Y", "Shift+S"]);
  assert.deepEqual(errors, []);
});
