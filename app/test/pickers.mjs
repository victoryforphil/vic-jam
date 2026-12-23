// Run after npm run build. Each test uses a new browser context with a synthetic board.
// Set SHOTS to a folder to save review screenshots there.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function openBoard(t, { colorScheme = "light", routes } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme });
  t.after(() => context.close());
  await routes?.(context);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(server.resolvedUrls.local[0] + "?local");
  await page.locator(".canvas").waitFor();
  return page;
}

const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const rows = page => page.locator(".iu-command-option");
const palette = async page => {
  await page.keyboard.press("k");
  return page.getByRole("combobox", { name: "Search commands" });
};
// A row's React key is its command ID. A repeated key makes React keep rows that no longer match.
async function uniqueIds(page, state) {
  await palette(page);
  const ids = await rows(page).evaluateAll(options => options.map(option =>
    option[Object.keys(option).find(key => key.startsWith("__reactFiber$"))].key));
  assert.ok(ids.length > 20, state);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], state);
  await page.keyboard.press("Escape");
}

async function drawTriangle(page) {
  await page.keyboard.press("p");
  for (const [x, y] of [[520, 260], [640, 480], [400, 480], [520, 260]]) await page.mouse.click(x, y);
  await page.locator(".shape.path").waitFor();
}

async function saveDrawing(page) {
  await page.locator(".shape.path .path-hit").click({ button: "right", force: true });
  await page.getByRole("menuitem", { name: "Save as custom drawing…" }).click();
  return page.getByRole("textbox", { name: "Drawing name" });
}

test("command IDs are unique and a new search leaves no old rows", async t => {
  const page = await openBoard(t);
  await uniqueIds(page, "empty board");

  const search = await palette(page);
  for (const word of ["sheet", "box", "sheet", "qqqq", "box", "sheet", "qqqq"]) await search.fill(word);
  assert.equal(await rows(page).count(), 0);
  await page.getByText("0 results").waitFor();
  await search.fill("");
  assert.equal(await page.getByRole("option", { name: "Place / Basic / Box", exact: true }).count(), 1);
  await page.keyboard.press("Escape");

  await page.keyboard.press("r");
  await page.mouse.click(300, 300);
  await page.keyboard.press("Escape");
  await uniqueIds(page, "a box");
  await page.keyboard.press("Shift+S");
  await page.mouse.click(900, 300);
  await page.keyboard.press("Escape");
  await uniqueIds(page, "a section");
  await page.keyboard.press("ControlOrMeta+a");
  await uniqueIds(page, "several items");
  await page.keyboard.press("Escape");
  await drawTriangle(page);
  await (await saveDrawing(page)).fill("Wedge");
  await page.keyboard.press("Enter");
  await uniqueIds(page, "a saved drawing");
});

for (const theme of ["light", "dark"]) {
  test(`the drawing name has one focus ring and its thumbnail stays clear, ${theme}`, async t => {
    const page = await openBoard(t, { colorScheme: theme });
    await drawTriangle(page);
    const name = await saveDrawing(page);
    await name.fill("Wedge");
    const rings = await name.evaluate(input => [input, input.closest(".iu-input")].map(el => getComputedStyle(el).outlineStyle));
    assert.deepEqual(rings, ["none", "solid"]);
    await shot(page, `name-${theme}`);
    await page.keyboard.press("Enter");

    await page.getByRole("button", { name: "More shapes", exact: true }).click();
    // The shape search and the board name are the other kit inputs on the board. Each has the field's ring only.
    const ringsOf = async input => input.evaluate(el => [el, el.closest(".iu-input")].map(node => getComputedStyle(node).outlineStyle));
    const search = page.getByRole("searchbox", { name: "Search shapes" });
    await search.focus();
    assert.deepEqual(await ringsOf(search), ["none", "solid"]);
    const tile = page.locator(".library-item[data-family=drawing]").first();
    const art = tile.locator(".drawing-art[data-ink]");
    const [ink, text, mask] = await art.evaluate(el => [getComputedStyle(el).backgroundColor,
      getComputedStyle(el.closest("button")).color, decodeURIComponent(el.style.maskImage)]);
    assert.equal(ink, text);
    assert.match(mask, /vector-effect:non-scaling-stroke/);
    // The canvas copy keeps the stored picture.
    assert.doesNotMatch(decodeURIComponent(await art.evaluate(el => el.style.maskImage)), /stroke-width:2\.5px/);
    await shot(page, `thumbnail-${theme}`);

    // A drawing with its own colors stays a picture, and the added style must leave it readable as SVG.
    await page.getByRole("button", { name: "Close shapes" }).click();
    for (const x of [800, 1000]) {
      await page.keyboard.press("r");
      await page.mouse.click(x, 300);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
    await page.locator(".shape.box").first().click();
    await page.locator(".shape.box").last().click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+g");
    await page.locator(".shape.box").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Save as custom drawing…" }).click();
    await page.getByRole("textbox", { name: "Drawing name" }).fill("Pair");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "More shapes", exact: true }).click();
    const picture = page.getByRole("button", { name: "Pair", exact: true }).locator("img.drawing-art");
    assert.ok(await picture.evaluate(img => img.decode().then(() => img.naturalWidth)) > 0);
    await shot(page, `colored-${theme}`);
  });
}

test("Revoke review link moves focus to the next control", async t => {
  const page = await openBoard(t, {
    routes: context => context.route("**/api/**", route => {
      const id = new URL(route.request().url()).pathname.split("/")[3];
      return route.fulfill({ json: { board: { formatVersion: 1, id, title: "Synthetic", revision: 1, nodes: [], edges: [] } } });
    }),
  });
  await page.keyboard.press("r");
  await page.mouse.click(300, 300);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const id = JSON.parse(localStorage.getItem("vic-jam:drafts:v1"))[0];
    localStorage.setItem(`vic-jam:sharing:${location.origin}:${id}`, JSON.stringify({ owner: "a".repeat(64), viewer: "b".repeat(64), revision: 1 }));
  });
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name: "Share" }).click();
  const revoke = page.getByRole("button", { name: "Revoke review link" });
  await revoke.focus();
  await page.keyboard.press("Enter");
  await revoke.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Create review link" }).and(page.locator(":focus")).waitFor();
});
