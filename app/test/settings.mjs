// Run after npm run build. Every run uses a new browser profile and a loopback preview.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

async function openBoard(t, options = {}) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  return page;
}

const dialog = page => page.getByRole("dialog", { name: "Settings", exact: true });
const pane = page => dialog(page).getByRole("tabpanel");
const tab = (page, name) => dialog(page).getByRole("tab", { name, exact: true });
const focused = locator => locator.and(locator.page().locator(":focus")).waitFor();

async function fileMenu(page, name) {
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name }).click();
}

const savedBoard = page => page.evaluate(() =>
  JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));

test("each entry point opens its own pane and the keyboard reaches every category", async t => {
  const page = await openBoard(t);
  await fileMenu(page, "Settings");
  await focused(tab(page, "Document"));
  for (const [key, name] of [["ArrowDown", "Appearance"], ["ArrowDown", "Canvas"], ["End", "About"], ["ArrowDown", "Document"],
    ["ArrowUp", "About"], ["Home", "Document"]]) {
    await page.keyboard.press(key);
    await focused(tab(page, name));
    assert.equal(await tab(page, name).getAttribute("aria-selected"), "true");
    assert.equal(await dialog(page).locator("[role=tab][tabindex='0']").count(), 1);
  }
  await pane(page).getByLabel("Board name").fill("Flight review");
  await page.keyboard.press("Enter");
  await dialog(page).waitFor({ state: "hidden" });
  assert.equal(await page.getByLabel("Board title").inputValue(), "Flight review");
  await focused(page.getByRole("button", { name: "File menu" }));

  await fileMenu(page, "Settings");
  await pane(page).getByLabel("Board name").fill("Discarded");
  await page.keyboard.press("Escape");
  await dialog(page).waitFor({ state: "hidden" });
  assert.equal(await page.getByLabel("Board title").inputValue(), "Flight review");

  await fileMenu(page, /About this build/);
  await focused(tab(page, "About"));
  await pane(page).getByText("Revision", { exact: true }).waitFor();
  await pane(page).getByRole("button", { name: "Copy" }).waitFor();
  const table = pane(page).getByRole("table", { name: "Recent changes" });
  assert.deepEqual(await table.getByRole("columnheader").allTextContents(), ["Hash", "Commit message"]);
  const rows = await table.locator("tbody tr").evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.textContent).join(" ")));
  const revision = (await pane(page).locator(".build-line").textContent()).match(/[0-9a-f]{40}/)[0];
  assert.deepEqual(rows, execFileSync("git", ["log", "-25", "--format=%h %s", revision], { encoding: "utf8" }).trimEnd().split("\n"));
  await dialog(page).getByRole("button", { name: "Close settings" }).click();

  const magnet = page.getByRole("button", { name: "Snapping", exact: true });
  await magnet.click();
  await page.getByRole("button", { name: "Snapping settings…" }).click();
  await focused(tab(page, "Canvas"));
  await pane(page).getByLabel("Snap to grid").check();
  await pane(page).getByLabel("Yarn physics").uncheck();
  await pane(page).getByRole("radio", { name: "Above tool dock" }).check({ force: true });
  await pane(page).getByRole("radio", { name: "Movable" }).check({ force: true });
  await page.keyboard.press("Escape");
  await focused(magnet);
  assert.deepEqual(await page.evaluate(() => ["snap-grid", "yarn-physics", "selection-tools", "shape-labels"].map(key => localStorage.getItem("vic-jam:" + key))), ["on", "off", "dock", "movable"]);

  await page.locator(".canvas").focus();
  await page.keyboard.press("k");
  await page.keyboard.type("code editor settings");
  await page.keyboard.press("Enter");
  await focused(tab(page, "Code editor"));
});

test("indent width reaches open code at once, survives reload and never touches source", async t => {
  const page = await openBoard(t);
  await page.mouse.click(300, 200, { button: "right" });
  await page.getByRole("menuitem", { name: /Code editor/ }).click();
  const code = page.locator(".cm-content"), lines = () => code.locator(".cm-line").allTextContents();
  const setIndent = async width => {
    await fileMenu(page, "Settings");
    await tab(page, "Code editor").click();
    await pane(page).getByRole("radio", { name: width, exact: true }).check({ force: true });
    await page.keyboard.press("Escape");
  };
  const edit = async () => { await page.locator(".shape.code").dblclick(); await focused(code); await page.keyboard.press("ControlOrMeta+End"); };
  await focused(code);
  await page.keyboard.type("if (ready) {");
  await page.keyboard.press("Enter");
  await page.keyboard.type("go()");
  assert.equal((await lines())[1], "  go()");

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => Object.values(localStorage).some(value => value.includes("go()")));
  const before = (await savedBoard(page)).nodes;
  await setIndent("8");
  assert.deepEqual((await savedBoard(page)).nodes, before);
  assert.equal(await code.evaluate(el => getComputedStyle(el).tabSize), "8");
  await edit();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("x");
  assert.ok((await lines()).includes("        x"), JSON.stringify(await lines()));
  await page.keyboard.press("Shift+Tab");
  assert.ok((await lines()).includes("x"));
  // Undo history from before the change is still there.
  for (let i = 0; i < 12; i++) await page.keyboard.press("ControlOrMeta+z");
  assert.ok(!(await lines()).join("").includes("go()"));
  for (let i = 0; i < 12; i++) await page.keyboard.press("ControlOrMeta+Shift+z");

  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await page.reload();
  await code.waitFor();
  assert.equal(await code.evaluate(el => getComputedStyle(el).tabSize), "8");
  assert.equal(JSON.stringify(await savedBoard(page)).includes("indent"), false);
});

test("a phone-width window keeps every category in view and the pane readable", async t => {
  for (const viewport of [{ width: 390, height: 740 }, { width: 320, height: 560 }]) {
    const page = await openBoard(t, { viewport });
    await fileMenu(page, "Settings");
    for (const name of ["Document", "Appearance", "Canvas", "Code editor", "Agents", "About"]) {
      await tab(page, name).click();
      const box = await tab(page, name).boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= viewport.width, `${name} at ${viewport.width}`);
      assert.equal(await pane(page).evaluate(el => el.scrollWidth > el.clientWidth), false, `${name} overflows at ${viewport.width}`);
    }
  }
});
