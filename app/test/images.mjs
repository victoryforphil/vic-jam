// Run from app/ after building the app and installing worker dependencies.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { start } from "../../worker/test/runtime.ts";
import { fileAction } from "./file-action.mjs";

const evidence = process.env.IMAGE_EVIDENCE && resolve(process.env.IMAGE_EVIDENCE);
process.chdir("../worker");

// Dispatch a file paste without reading or replacing the desktop clipboard.
async function paste(page) {
  return page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 420;
    const c = canvas.getContext("2d");
    c.fillStyle = "#13273d";
    c.fillRect(0, 0, 720, 420);
    c.font = "bold 24px monospace";
    c.fillStyle = "#aadfd4";
    c.fillText("ORBIT  /  04", 36, 50);
    c.fillStyle = "#fea968";
    c.beginPath(); c.arc(454, 209, 115, 0, 2 * Math.PI); c.fill();
    for (let i = 0; i < 6; i++) {
      c.strokeStyle = "#aadfd4";
      c.lineWidth = 2;
      c.beginPath(); c.ellipse(360, 220, 295, 47 + i * 14, -0.3, 0, 2 * Math.PI); c.stroke();
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const data = new DataTransfer();
    data.items.add(new File([blob], "orbit.png", { type: blob.type }));
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test("paste, edit, recover, publish, retry and revoke a synthetic image", async t => {
  await mkdir(".wrangler", { recursive: true });
  const dir = await mkdtemp(resolve(".wrangler/images-"));
  const server = await start(dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  page.setDefaultTimeout(6000);
  const button = name => page.getByRole("button", { name, exact: true });
  const shot = async (name, target = page) => {
    if (!evidence) return;
    await target.screenshot({ path: resolve(evidence, `image-${name}.png`), animations: "disabled" });
  };
  await page.goto(server.url);
  await page.getByLabel("Board title").focus();
  assert.equal(await paste(page), false);
  await button("Zoom out").click();
  assert.equal(await paste(page), true);
  const image = page.locator(".shape.image");
  await image.locator("img").waitFor();
  assert.equal(await image.locator(".image-corner").count(), 4);
  await page.keyboard.press("Enter");
  assert.equal(await page.getByRole("textbox", { name: "Edit label" }).count(), 0);
  await image.click({ button: "right" });
  await page.getByRole("menu", { name: "Image actions" }).waitFor();
  await page.keyboard.press("Escape");
  const box = await image.boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - 640) < 1 && Math.abs(box.width - 576) < 1);
  await shot("selected");
  await page.mouse.move(640, 400);
  await page.mouse.down(); await page.mouse.move(530, 360); await page.mouse.up();
  const moved = await image.boundingBox();
  assert.ok(Math.abs(moved.x - box.x + 110) < 1);
  await page.mouse.move(moved.x, moved.y);
  await page.mouse.down(); await page.mouse.move(moved.x + 85, moved.y + 30); await page.mouse.up();
  const resized = await image.boundingBox();
  assert.ok(resized.width < moved.width && Math.abs(resized.width / resized.height - 12 / 7) < 0.001);
  assert.ok(Math.abs(resized.x + resized.width - moved.x - moved.width) < 1);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  assert.equal(await image.count(), 0);
  await button("Redo").click();
  await image.locator("img").waitFor();
  await page.reload();
  await image.locator("img").waitFor();
  const board = await page.evaluate(() => JSON.parse(localStorage["vic-jam:board:" + localStorage["vic-jam:last-board"]]));
  assert.ok(board.nodes[0].assetId && JSON.stringify(board).length < 600);
  // Frame one image. Only the flag changes, and the picture does not move by a pixel.
  const frame = button("Frame");
  const saved = framed => page.waitForFunction(want => {
    const { nodes } = JSON.parse(localStorage["vic-jam:board:" + localStorage["vic-jam:last-board"]]);
    return nodes[0].framed === want && nodes[0];
  }, framed).then(handle => handle.jsonValue());
  const picture = image.locator("img");
  await image.click();
  assert.equal(await frame.getAttribute("aria-pressed"), "false");
  const before = await picture.boundingBox(), toggle = await frame.boundingBox();
  await frame.click();
  assert.deepEqual(await saved(true), { ...board.nodes[0], framed: true });
  assert.equal(await frame.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await picture.boundingBox(), before);
  assert.deepEqual(await frame.boundingBox(), toggle);
  const mat = await image.locator(".image-frame").boundingBox();
  assert.ok(mat.x < before.x && mat.width > before.width);
  await shot("framed");
  await page.keyboard.press("f");
  assert.deepEqual(await saved(undefined), board.nodes[0]);
  await frame.focus();
  await page.keyboard.press("Space");
  await saved(true);
  assert.equal(await frame.evaluate(el => el === document.activeElement), true);
  await image.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove frame" }).click();
  await saved(undefined);
  await page.keyboard.press("Control+z");
  await saved(true);
  await page.keyboard.press("Control+Shift+z");
  await saved(undefined);
  await page.keyboard.press("Control+z");
  await page.reload();
  await picture.waitFor();
  await saved(true);
  let release;
  const delay = new Promise(resolve => { release = resolve; });
  await page.route("**/images/*", async route => {
    await delay;
    await route.fulfill({ status: 503 });
  }, { times: 1 });
  await fileAction(page, "Share");
  await button("Create review link").click();
  await image.locator(".image-progress").waitFor();
  await shot("uploading");
  release();
  await button("Retry upload").waitFor();
  await shot("failed");
  await button("Retry upload").click();
  await button("Revoke review link").waitFor();
  const link = await page.evaluate(id => {
    const { viewer } = JSON.parse(localStorage["vic-jam:sharing:" + location.origin + ":" + id]);
    return location.origin + "/#view=" + id + "." + viewer;
  }, board.id);
  const review = await browser.newPage({ viewport: { width: 390, height: 720 }, colorScheme: "dark" });
  review.setDefaultTimeout(6000);
  await review.goto(link);
  await review.locator(".board-image img").evaluate(img => img.decode());
  assert.equal(await review.locator(".shape.image.framed").count(), 1);
  assert.equal(await review.getByRole("button", { name: "Frame", exact: true }).count(), 0);
  assert.equal(await paste(review), false);
  assert.equal(await review.evaluate(() => localStorage.getItem("vic-jam:last-board")), null);
  await shot("review", review);
  await review.route("**/images/*", route => route.fulfill({ status: 404 }));
  await review.reload();
  await review.getByText("Image unavailable").waitFor();
  await button("Close sharing").click();
  assert.equal(await paste(page), true);
  await image.nth(1).locator("img").waitFor();
  let uploads = 0;
  page.on("request", request => { if (request.method() === "PUT" && request.url().includes("/images/")) uploads++; });
  await fileAction(page, "Share");
  await page.getByRole("button", { name: /^Publish revision/ }).click();
  await page.getByText("Update published.").waitFor();
  assert.equal(uploads, 0);
  await button("Revoke review link").click();
  await page.getByText(/Link revoked/).waitFor();
  await review.reload();
  await review.getByText(/invalid or revoked/).waitFor();
});
