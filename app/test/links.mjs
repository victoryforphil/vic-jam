// Run against a local board Worker after building the app, never against a remote board.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright-core";
import { serve } from "../../worker/previews/router.mjs";
import { fileAction } from "./file-action.mjs";

const origin = process.env.BOARD_ORIGIN;
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const article = "https://en.wikipedia.org/wiki/Signal_Harbor?private=yes#chart";
const api = "https://en.wikipedia.org/api/rest_v1/page/summary/Signal_Harbor";
const thumbnail = "https://upload.wikimedia.org/wikipedia/fixture.png";
const cors = { "Access-Control-Allow-Origin": "*" };

test("paste, opt-in, drag, undo, JSON, shared view and offline fallback", async t => {
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const requests = [];
  let mode = "ok";
  const late = Promise.withResolvers();
  const hero = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(420, 180);
    const c = canvas.getContext("2d");
    c.fillStyle = "#92d3d6";
    c.fillRect(0, 0, 420, 180);
    c.fillStyle = "#ffdc8d";
    c.beginPath(); c.arc(286, 62, 37, 0, Math.PI * 2); c.fill();
    for (const [index, color] of ["#448891", "#21626e", "#113d53"].entries()) {
      c.fillStyle = color;
      for (let x = 0; x < 420; x++) c.fillRect(x, 105 + index * 25 + Math.sin(x / 35 + index * 2) * 12, 1, 100);
    }
    return Array.from(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()));
  });
  await context.route("**/*", route => {
    const url = route.request().url();
    if (url.startsWith(origin + "/")) return route.continue();
    if (url === "https://example.org/survey/field-notes") return route.fulfill({ body: "Synthetic source" });
    requests.push(url);
    if (url === thumbnail) return route.fulfill({ headers: cors, contentType: "image/png", body: Buffer.from(hero) });
    if (url === api) {
      if (mode === "redirect") return route.fulfill({ status: 302, headers: { ...cors, location: "http://127.0.0.1:1/blocked" } });
      if (mode === "offline") return route.abort("internetdisconnected");
      if (mode === "timeout") return;
      if (mode === "late") {
        late.resolve(route);
        return;
      }
      return route.fulfill({ headers: cors, json: { title: "Signal Harbor", extract: "A sheltered inlet where the coastal survey team measures tides and currents.", thumbnail: { source: thumbnail } } });
    }
    return route.abort();
  });
  await page.goto(origin);
  const button = name => page.getByRole("button", { name, exact: true });
  const press = key => page.keyboard.press(key);
  const cards = page.locator(".link-card");
  const paste = async (text, x, y, image) => {
    if (x) await page.mouse.click(x, y);
    return page.evaluate(({ text, image }) => {
      const data = new DataTransfer();
      if (image) data.items.add(new File([Uint8Array.from(image)], "survey.png", { type: "image/png" }));
      data.setData("text/plain", text);
      return !document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true, bubbles: true }));
    }, { text, image });
  };
  await page.locator(".canvas").waitFor();
  await page.getByLabel("Board title").fill("Coastal survey");
  assert.equal(await paste(article), false);
  await page.mouse.dblclick(300, 240);
  const label = page.getByRole("textbox", { name: "Edit label" });
  await label.waitFor();
  await paste(article);
  assert.equal(await label.textContent(), article);
  await paste(article, null, null, hero);
  assert.equal(await label.textContent(), article.repeat(2));
  assert.equal(await page.locator(".shape.image, .shape.link").count(), 0);
  await press("Escape");
  await press("Control+z");
  assert.equal(await paste("javascript:alert(1)", 260, 290), false);
  assert.equal(await paste(article, 300, 300, hero), true);
  await page.locator(".shape.image img").waitFor();
  assert.equal(await cards.count(), 0);
  await press("Control+z");
  await page.locator(".shape.image").waitFor({ state: "detached" });
  assert.equal(await paste(article, 300, 300), true);
  await cards.waitFor();
  assert.deepEqual(requests, []);
  await press("Control+z");
  assert.equal(await cards.count(), 0);
  await press("Control+y");
  await cards.click();
  assert.equal(await page.getByRole("toolbar", { name: "Label formatting" }).count(), 0);
  await press("Enter");
  assert.equal(await paste(article), false);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Open en.wikipedia.org");
  const load = button("Load Wikipedia preview");
  await load.click();
  await page.locator(".link-card img").waitFor();
  assert.deepEqual(requests, [api, thumbnail]);
  assert.match(await cards.innerText(), /Signal Harbor/);
  const before = await cards.boundingBox();
  await page.mouse.move(before.x + 50, before.y + 40);
  await page.mouse.down();
  await page.mouse.move(300, 265, { steps: 5 });
  await page.mouse.up();
  assert.equal(Math.round((await cards.boundingBox()).x), 250);
  await paste("https://example.org/survey/field-notes", 710, 260);
  await paste("https://github.com/coastal-lab/tide-gauge", 710, 430);
  assert.equal(await cards.count(), 3);
  if (process.env.EVIDENCE) await page.screenshot({ path: process.env.EVIDENCE + "/link-cards.png" });
  const download = page.waitForEvent("download");
  await fileAction(page, "Save JSON");
  const file = await (await download).path();
  const document = JSON.parse(await readFile(file, "utf8"));
  assert.equal(document.nodes[0].label, article);
  assert.match(document.nodes[0].preview.image, /^data:image\/jpeg/);
  page.on("dialog", dialog => dialog.accept());
  const picker = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await picker).setFiles(file);
  await page.getByTitle("Reset zoom").filter({ hasNotText: "100%" }).waitFor();
  assert.equal(await cards.count(), 3);
  await fileAction(page, "Share");
  await button("Create link").click();
  await button("Copy link").waitFor();
  const grant = await page.evaluate(() => {
    const id = localStorage.getItem("vic-jam:last-board");
    const { viewer } = JSON.parse(localStorage.getItem(`vic-jam:sharing:${location.origin}:${id}`));
    return `#view=${id}.${viewer}`;
  });
  await page.goto(origin + "/" + grant);
  await page.locator(".review-title").waitFor();
  assert.equal(await cards.count(), 3);
  assert.equal(await paste(article, 160, 175), false);
  const opened = context.waitForEvent("page");
  await button("Open example.org").click();
  const external = await opened;
  await external.waitForLoadState();
  assert.equal(external.url(), "https://example.org/survey/field-notes");
  assert.equal(await external.evaluate(() => window.opener), null);
  await external.close();
  assert.deepEqual(requests, [api, thumbnail]);
  await page.setViewportSize({ width: 390, height: 750 });
  await page.emulateMedia({ colorScheme: "dark" });
  await button("Fit board").click();
  if (process.env.EVIDENCE) await page.screenshot({ path: process.env.EVIDENCE + "/link-review.png" });
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto(origin + "/");
  await fileAction(page, "New board");
  await cards.first().waitFor({ state: "detached" });
  await paste(article, 400, 320);
  for (mode of ["redirect", "offline", "timeout"]) {
    await page.locator(".link-actions button").first().click();
    await button("Unavailable · Retry").waitFor();
    assert.match(await cards.innerText(), /Signal_Harbor/);
    assert.equal(requests.at(-1), api);
  }
  mode = "late";
  await button("Unavailable · Retry").click();
  const pending = await late.promise;
  await button("Delete").click();
  await pending.fulfill({ headers: cors, json: { title: "Too late" } });
  await page.getByText("Saved locally").waitFor();
  assert.equal(await cards.count(), 0);
  // Apply the static PR router's actual policy; its self-only rule must fail closed.
  const response = await serve(new Request("https://jam-pr-20.victoryfor.dev/"),
    { ORIGIN_CLIENT: "test", ORIGIN_SECRET: "test" }, async () => new Response(""), async () => true);
  const csp = response.headers.get("content-security-policy");
  assert.ok(csp);
  await page.route(origin + "/", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": csp } });
  });
  await page.reload();
  await page.locator(".canvas").waitFor();
  const count = requests.length;
  await paste(article, 390, 320);
  await load.click();
  await button("Unavailable · Retry").waitFor();
  assert.equal(requests.length, count);
});
