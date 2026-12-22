// Run from app after npm run build: node test/sections.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { fileAction } from "./file-action.mjs";

test("draw, rename, drag, resize, remove, undo and fit nested sections", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: "light" });
  page.setDefaultTimeout(4000);
  const { mouse, keyboard } = page;
  const sections = page.locator(".section");
  const worker = page.getByRole("button", { name: "Worker", exact: true });
  async function drag(x, y, endX, endY) {
    await mouse.move(x, y);
    await mouse.down();
    await mouse.move(endX, endY, { steps: 5 });
    await mouse.up();
  }
  async function name(text) {
    await keyboard.type(text);
    await keyboard.press("Enter");
  }
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  await page.getByLabel("Board title").fill("Request routing");
  await keyboard.press("Enter");
  await page.locator(".canvas").focus();
  for (const [x, label] of [[300, "Gateway"], [700, "Worker"], [1040, "Queue"]]) {
    await keyboard.press("r");
    await mouse.click(x, 510);
    await name(label);
  }
  for (const [x, end, label] of [[300, 700, "POST"], [700, 1040, "Accepted"]]) {
    await keyboard.press("x");
    await drag(x + 80, 510, end - 80, 510);
    await keyboard.press("Enter");
    await name(label);
  }
  await keyboard.press("Shift+s");
  await drag(130, 180, 1300, 780);
  await name("RFC");
  await page.getByRole("button", { name: "Section", exact: true }).click();
  await drag(450, 260, 1240, 730);
  await name("Processing");
  await keyboard.press("Shift+s");
  await drag(550, 345, 1180, 660);
  await name("Validation");
  await keyboard.press("Escape");
  await drag(155, 195, 180, 215);
  assert.equal((await worker.boundingBox()).x, 641);
  await drag(600, 380, 625, 410);
  assert.equal((await worker.boundingBox()).x, 666);
  assert.equal((await sections.nth(1).boundingBox()).x, 475);
  assert.deepEqual(await page.locator(".edge-label").allTextContents(), ["POST", "Accepted"]);
  const handle = await page.locator(".resize-handle.se").boundingBox();
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await drag(x, y, x + 20, y + 10);
  assert.equal((await sections.last().boundingBox()).width, 650);
  await keyboard.press("Delete");
  assert.equal(await sections.count(), 2);
  assert.equal((await worker.boundingBox()).x, 666);
  await keyboard.press("Control+z");
  assert.equal(await sections.count(), 3);
  await keyboard.press("Shift+s");
  await drag(185, 355, 565, 695);
  await name("Intake");
  await sections.nth(1).focus();
  await keyboard.press("Shift+Tab");
  assert.ok(await sections.first().evaluate(el => el === document.activeElement));
  await keyboard.press("Enter");
  await name("RFC · Request path");
  await keyboard.press("Escape");
  await page.getByText("Saved locally", { exact: true }).waitFor();
  await page.reload();
  await page.getByText("RFC · Request path", { exact: true }).waitFor();
  assert.equal(await sections.count(), 4);
  const download = page.waitForEvent("download");
  await fileAction(page, "Save JSON");
  const file = await download;
  const { nodes, edges } = JSON.parse(await readFile(await file.path(), "utf8"));
  const [gatewayNode, workerNode, queue, rfc, processing, validation, intake] = nodes;
  assert.equal(rfc.label, "RFC · Request path");
  assert.equal(gatewayNode.parentId, intake.id);
  assert.equal(intake.parentId, rfc.id);
  assert.equal(processing.parentId, rfc.id);
  assert.equal(validation.parentId, processing.id);
  assert.equal(workerNode.parentId, validation.id);
  assert.equal(queue.parentId, validation.id);
  assert.deepEqual(edges.map(({ from, to, label }) => [from, to, label]), [
    [gatewayNode.id, workerNode.id, "POST"], [workerNode.id, queue.id, "Accepted"],
  ]);
  if (process.env.EVIDENCE) {
    await file.saveAs(`${process.env.EVIDENCE}/sections.vicjam.json`);
    await page.screenshot({ path: `${process.env.EVIDENCE}/sections.png` });
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByLabel("Zoom out").click();
  await sections.nth(2).focus();
  if (process.env.EVIDENCE) await page.screenshot({ path: `${process.env.EVIDENCE}/sections-dark.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await keyboard.press("Shift+2");
  const fitted = await sections.nth(2).boundingBox();
  assert.ok(fitted.x > 0 && fitted.x + fitted.width < 390 && fitted.width > 300);
  assert.ok(fitted.y > 150 && fitted.y + fitted.height < 690);
  if (process.env.EVIDENCE) await page.screenshot({ path: `${process.env.EVIDENCE}/section-fit.png` });
  await keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Rename section" }).click();
  await keyboard.press("Shift+S");
  assert.equal(await page.getByLabel("Edit label").textContent(), "S");
  await keyboard.press("Escape");
  await keyboard.press("Shift+s");
  await keyboard.press("Enter");
  await keyboard.type("Keyboard ");
  await keyboard.press("Control+b");
  await name("section");
  assert.equal(await sections.count(), 5);
  assert.equal(await sections.last().textContent(), "Keyboard section");
  assert.equal(await sections.last().locator('[data-format~="Bold"]').textContent(), "section");
});
