// Run against a local board Worker after building the app, never against a remote board.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright-core";
import { serve } from "../../worker/previews/router.mjs";
import { fileAction } from "./file-action.mjs";

const origin = process.env.BOARD_ORIGIN;
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const video = "https://www.youtube.com/watch?v=RfcPlan_071&tracking=synthetic#intro";
const api = "https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DRfcPlan_071&format=json";
const thumbnail = "https://i.ytimg.com/vi/RfcPlan_071/hqdefault.jpg";
const vimeo = "https://vimeo.com/710000071?tracking=synthetic#intro";
const vimeoApi = "https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F710000071&width=480";
const vimeoHero = "https://i.vimeocdn.com/video/271000071-d_480x270";
const cors = { "Access-Control-Allow-Origin": "*" };

test("paste, opt-in, drag, undo, JSON, shared view and offline fallback", async t => {
  const useWebKit = process.env.BROWSER === "webkit";
  const browser = useWebKit ? await webkit.launch() :
    await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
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
    if (url === thumbnail || url === vimeoHero) {
      return route.fulfill({ headers: cors, contentType: "image/png", body: Buffer.from(hero) });
    }
    if (url === vimeoApi) return route.fulfill({ headers: cors, json: {
      type: "video", title: "Field kit storyboard", author_name: "Survey studio", thumbnail_url: vimeoHero + "?region=us",
    } });
    if (url === api) {
      if (mode === "redirect") return route.fulfill({ status: 302, headers: { ...cors, location: "http://127.0.0.1:1/blocked" } });
      if (mode === "offline") return route.abort("internetdisconnected");
      if (mode === "timeout") return;
      if (mode === "late") {
        late.resolve(route);
        return;
      }
      return route.fulfill({ headers: cors, json: {
        type: "video", title: "Signal Harbor walkthrough", author_name: "Coastal lab", thumbnail_url: thumbnail,
        html: '<iframe src="https://example.test/not-an-embed">',
      } });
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
      data.setData("text/plain", text);
      if (image) data.items.add(new File([Uint8Array.from(image)], "survey.png", { type: "image/png" }));
      return !document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true, bubbles: true }));
    }, { text, image });
  };
  await page.locator(".canvas").waitFor();
  await page.getByLabel("Board title").fill("Coastal survey");
  assert.equal(await paste(video), false);
  await page.mouse.dblclick(300, 240);
  const label = page.getByRole("textbox", { name: "Edit label" });
  await label.waitFor();
  await paste(video);
  assert.equal(await label.textContent(), video);
  await paste(video, null, null, hero);
  assert.equal(await label.textContent(), video.repeat(2));
  assert.equal(await page.locator(".shape.image, .shape.link").count(), 0);
  await press("Escape");
  await press("Control+z");
  assert.equal(await paste("javascript:alert(1)", 260, 290), false);
  // Headless WebKit on Linux cannot store the synthetic clipboard Blob in IndexedDB.
  if (!useWebKit) {
    assert.equal(await paste(video, 300, 300, hero), true);
    await page.locator(".shape.image img").waitFor();
    assert.equal(await cards.count(), 0);
    await press("Control+z");
    await page.locator(".shape.image").waitFor({ state: "detached" });
  }
  assert.equal(await paste(video, 300, 300), true);
  await cards.waitFor();
  assert.deepEqual(requests, []);
  await press("Control+z");
  assert.equal(await cards.count(), 0);
  await press("Control+y");
  await cards.click();
  assert.equal(await page.getByRole("toolbar", { name: "Label formatting" }).count(), 0);
  await press("Enter");
  assert.equal(await paste(video), false);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Open www.youtube.com");
  const load = button("Load YouTube preview");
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
  await paste("https://example.org/survey/field-notes", 380, 510);
  await page.getByText("Link only", { exact: true }).waitFor();
  await paste(vimeo, 710, 260);
  assert.equal(await cards.count(), 3);
  assert.deepEqual(requests, [api, thumbnail]);
  await button("Load Vimeo preview").click();
  await cards.filter({ hasText: "Field kit storyboard" }).locator("img").waitFor();
  assert.deepEqual(requests, [api, thumbnail, vimeoApi, vimeoHero]);
  assert.equal(await page.locator("iframe").count(), 0);
  if (process.env.EVIDENCE) await page.screenshot({ path: process.env.EVIDENCE + "/link-cards.png" });
  const download = page.waitForEvent("download");
  await fileAction(page, "Save JSON");
  const file = await (await download).path();
  const document = JSON.parse(await readFile(file, "utf8"));
  assert.equal(document.nodes[0].label, video);
  assert.equal(document.nodes[2].label, vimeo);
  for (const index of [0, 2]) assert.match(document.nodes[index].preview.image, /^data:image\/jpeg/);
  page.on("dialog", dialog => dialog.accept());
  const picker = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await picker).setFiles(file);
  await page.getByTitle("Reset zoom").filter({ hasNotText: "100%" }).waitFor();
  assert.equal(await cards.count(), 3);
  const canvas = page.locator(".canvas");
  await canvas.focus();
  await press("Shift+s");
  await press("Enter");
  await page.keyboard.type("Survey");
  await press("Enter");
  const section = button("Section: Survey");
  await section.waitFor();
  await fileAction(page, "Share");
  await button("Create review link").click();
  await button("Copy review link").waitFor();
  const grantState = () => page.evaluate(() => {
    const id = localStorage.getItem("vic-jam:last-board");
    const raw = localStorage.getItem(`vic-jam:sharing:${location.origin}:${id}`);
    return { raw, hash: `#view=${id}.${JSON.parse(raw).viewer}` };
  });
  const grant = await grantState();
  const share = page.getByRole("dialog", { name: "Share", exact: true });
  const fallback = page.getByRole("textbox", { name: "Review link URL" });
  await page.evaluate(() => {
    window.reviewCopies = [];
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: url => {
        window.reviewCopies.push(url);
        return Promise.reject(new Error("Clipboard unavailable"));
      },
    } });
  });
  await button("Copy review link").click();
  await fallback.focus();
  assert.equal(await fallback.inputValue(), origin + "/" + grant.hash);
  await button("Close sharing").click();
  await share.waitFor({ state: "detached" });
  assert.equal(await button("File menu").evaluate(el => document.activeElement === el), true);

  const checking = Promise.withResolvers();
  const releaseCheck = Promise.withResolvers();
  await page.route("**/api/boards/*/viewer", async route => {
    checking.resolve();
    await releaseCheck.promise;
    await route.continue();
  }, { times: 1 });
  await section.focus();
  await press("Shift+F10");
  await page.getByRole("menuitem", { name: "Copy section review link" }).click();
  await checking.promise;
  assert.equal(await share.getByRole("status").innerText(), "Checking sharing…");
  const checked = page.waitForResponse(response => response.url().endsWith("/viewer"));
  await press("Escape");
  releaseCheck.resolve();
  assert.equal((await checked).ok(), true);
  await share.waitFor({ state: "detached" });
  assert.equal(await canvas.evaluate(el => document.activeElement === el), true);
  assert.deepEqual(await page.evaluate(() => window.reviewCopies), [origin + "/" + grant.hash]);
  assert.deepEqual(await grantState(), grant);
  await page.goto(origin + "/" + grant.hash);
  await page.locator(".review-title").waitFor();
  assert.equal(await cards.count(), 3);
  assert.equal(await paste(video, 160, 175), false);
  assert.equal(await page.locator(".link-actions").count(), 0);
  assert.equal(await cards.locator("img").count(), 2);
  const opened = context.waitForEvent("page");
  await button("Open example.org").click();
  const external = await opened;
  await external.waitForLoadState();
  assert.equal(external.url(), "https://example.org/survey/field-notes");
  assert.equal(await external.evaluate(() => window.opener), null);
  await external.close();
  assert.deepEqual(requests, [api, thumbnail, vimeoApi, vimeoHero]);
  await page.setViewportSize({ width: 390, height: 750 });
  await page.emulateMedia({ colorScheme: "dark" });
  await button("Fit board").click();
  if (process.env.EVIDENCE) await page.screenshot({ path: process.env.EVIDENCE + "/link-review.png" });
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto(origin + "/");
  await fileAction(page, "New board");
  await cards.first().waitFor({ state: "detached" });
  await paste(video, 400, 320);
  // Playwright's WebKit interception cannot synthesize a 302 response.
  for (mode of useWebKit ? ["offline", "timeout"] : ["redirect", "offline", "timeout"]) {
    await page.locator(".link-actions button").first().click();
    await button("Unavailable · Retry").waitFor();
    assert.match(await cards.innerText(), /\/watch\?…/);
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
  await paste(video, 390, 320);
  await load.click();
  await button("Unavailable · Retry").waitFor();
  assert.equal(requests.length, count);
});
