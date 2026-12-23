// Run after npm run build. Headless Chrome with classic (space-taking) scrollbars and a synthetic board.
// SHOTS=<dir> also saves screenshots.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const long = "Check the queue, retry three times, then park the job";
const title = "Ingestion pipeline, retries and backfill ownership for the quarter";
const box = (id, type, x, y, width, height, label, extra) => ({ id, type, x, y, width, height, label, ...extra });
const cells = Array.from({ length: 8 }, (_, row) => Array.from({ length: 4 }, (_, column) => `Row ${row} col ${column}`));
const nodes = [
  box("plain", "box", 0, 0, 170, 90, "Check the queue and retry the job later"),
  box("diamond", "diamond", 200, 0, 200, 150, "Retry the job later?"),
  box("ellipse", "ellipse", 430, 0, 190, 100, "Check the queue, then park it"),
  box("sized", "box", 0, 180, 190, 110, "Retry the job after a delay", { fontSize: 20 }),
  box("faced", "box", 220, 180, 170, 90, "Retry the job after a delay", { typeface: "Handwritten" }),
  box("mixed", "box", 430, 180, 190, 100, "Retry the job later today", { runs: [{ text: "Retry the " }, { text: "job", marks: ["Bold"] }, { text: " later today" }] }),
  box("text", "text", 0, 320, 240, 100, "Release plan\nCheck the queue\nPark the job", { blocks: [{ line: 0, type: "heading", level: 1 }, { line: 1, type: "bullet", level: 0 }, { line: 2, type: "bullet", level: 0 }] }),
  box("narrow", "box", 270, 320, 120, 90, long),
  box("tiny", "box", 430, 320, 90, 48, long),
  box("code", "code", 0, 460, 240, 140, "", { language: "javascript", source: Array.from({ length: 12 }, (_, line) => `const line${line} = "a long line that runs past the right edge of the panel";`).join("\n") }),
  box("sheet", "table", 270, 460, 240, 140, "Jobs", { cells }),
  box("note", "note", 540, 460, 240, 140, "", { view: "document", notes: Array.from({ length: 12 }, (_, line) => `Step ${line}: check the queue.`).join("\n\n") }),
  box("section", "section", 660, 0, 320, 260, title),
  box("inside", "box", 690, 60, 170, 90, "Worker", { parentId: "section" }),
  box("nested", "section", 690, 170, 140, 70, "Nested retry lane for failed jobs", { parentId: "section" }),
  box("small", "section", 660, 290, 64, 44, "Section with a rather long name"),
];
const board = { formatVersion: 1, id: "text-fit", title: "Text fit", revision: 1, nodes,
  edges: [{ id: "wire", from: { x: 0, y: 660 }, to: { x: 240, y: 660 }, route: "straight", label: "POST /jobs\nqueued" }] };

/** Each rendered line of text, in page pixels. */
const lines = locator => locator.evaluate(root => {
  const found = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const { left, right, top, bottom, width } of range.getClientRects()) {
      if (!width) continue;
      const row = found.find(row => Math.abs(row.top + row.bottom - top - bottom) < (bottom - top));
      if (row) Object.assign(row, { left: Math.min(row.left, left), right: Math.max(row.right, right), top: Math.min(row.top, top), bottom: Math.max(row.bottom, bottom) });
      else found.push({ left, right, top, bottom });
    }
  }
  return found;
});

test("labels keep their place, scrollbars stay compact and section titles keep to their row", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  let executablePath = process.env.CHROME_BIN;
  if (process.platform === "darwin") {
    // macOS overlays its scrollbars unless this process is told otherwise, and Playwright rejects the value as an argument.
    const directory = await mkdtemp(join(tmpdir(), "vic-jam-chrome-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const chrome = executablePath ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    executablePath = join(directory, "chrome");
    await writeFile(executablePath, `#!/bin/sh\nexec "${chrome}" "$@" -AppleShowScrollBars Always\n`, { mode: 0o755 });
  }
  const browser = await chromium.launch({
    ...executablePath ? { executablePath } : { channel: "chrome" },
    // Headless Chrome hides scrollbars by default, which would hide the problem.
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  page.setDefaultTimeout(5000);
  await page.addInitScript(board => {
    localStorage.setItem("vic-jam:board:" + board.id, JSON.stringify(board));
    localStorage.setItem("vic-jam:last-board", board.id);
  }, board);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('[data-item="code"] .cm-scroller').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const item = id => page.locator(`[data-item="${id}"]:is(.shape, .edge-label)`);
  const caption = id => item(id).locator(".caption");
  const editor = page.locator(".label-editor .ProseMirror");
  const shot = name => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  const classic = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("div"));
    probe.style.cssText = "position:fixed;width:100px;height:100px;overflow:scroll";
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  });
  assert.ok(classic >= 14, `Needs classic scrollbars, found ${classic}px`);

  const zoomReadout = page.getByTitle("Reset zoom");
  async function zoomTo(percent) {
    await zoomReadout.click();
    await page.mouse.move(640, 400);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -Math.log(percent / 100) / 0.003);
    await page.keyboard.up("Control");
    await page.waitForFunction(text => document.querySelector('[title="Reset zoom"]').textContent === text, percent + "%");
  }
  /** Pans with the wheel until the item is in the middle of the window. */
  async function center(id) {
    const { x, y, width, height } = await item(id).boundingBox();
    await page.mouse.move(5, 400);
    let dx = x + width / 2 - 640, dy = y + height / 2 - 400;
    // Larger steps would zoom.
    while (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      const step = value => Math.max(-70, Math.min(70, value));
      await page.mouse.wheel(step(dx), step(dy));
      dx -= step(dx);
      dy -= step(dy);
    }
    await page.waitForTimeout(30);
  }

  await shot("board");
  for (const percent of [50, 100, 200]) {
    await zoomTo(percent);
    for (const id of ["plain", "diamond", "ellipse", "sized", "faced", "mixed", "text", "narrow", "tiny", "wire"]) {
      await center(id);
      const words = id === "wire" ? item(id) : caption(id);
      const committed = await lines(words);
      await item(id).dblclick();
      await editor.waitFor();
      const editing = await lines(editor);
      if (percent === 200 && (id === "plain" || id === "narrow")) await shot(`${id}-editing`);
      const overflows = id === "narrow" || id === "tiny";
      const { bar, scrolls } = await page.locator(".label-editor").evaluate(el => ({ bar: el.offsetWidth - el.clientWidth, scrolls: el.scrollHeight > el.clientHeight }));
      assert.equal(bar, 0, `${id} label editor has no scrollbar`);
      if (id === "narrow") assert.ok(scrolls, "the long label still scrolls");
      assert.equal(editing.length, committed.length, `${id} at ${percent}% wraps the same`);
      committed.forEach((line, index) => {
        // A label too long for its shape scrolls to the caret, so only its wrapping is comparable.
        for (const side of overflows ? ["left", "right"] : ["left", "right", "top", "bottom"]) {
          const shift = editing[index][side] - line[side];
          assert.ok(Math.abs(shift) <= 0.5, `${id} line ${index + 1} ${side} moved ${shift}px at ${percent}%`);
        }
      });
      await page.keyboard.press("Escape");
      await editor.waitFor({ state: "detached" });
    }
    for (const selector of ['[data-item="code"] .cm-scroller', '[data-item="sheet"] .table-scroll', '[data-item="note"] .note-scroll']) {
      const bar = await page.locator(selector).evaluate(el => el.offsetWidth - el.clientWidth - parseFloat(getComputedStyle(el).borderLeftWidth) * 2);
      assert.ok(bar > 0 && bar <= 11, `${selector} has a ${bar}px scrollbar`);
    }
    if (percent === 200) {
      await center("sheet");
      await shot("scrollbars");
    }
  }

  await zoomTo(100);
  for (const [id, text] of [["section", title], ["nested", "Nested retry lane for failed jobs"], ["small", "Section with a rather long name"]]) {
    await center(id);
    const heading = caption(id);
    assert.equal(await heading.getAttribute("title"), text);
    const { height, clipped, ellipsis } = await heading.evaluate(el => ({ height: el.offsetHeight, clipped: el.scrollWidth > el.clientWidth, ellipsis: getComputedStyle(el).textOverflow }));
    assert.ok(height < 45, `${id} title is one row, not ${height}px`);
    assert.ok(clipped);
    assert.equal(ellipsis, "ellipsis");
    await shot(`${id}-title`);
    await heading.dblclick();
    await editor.waitFor();
    assert.equal(await editor.textContent(), text);
    assert.ok((await page.locator(".label-editor").boundingBox()).width > 250, `${id} title editor is readable`);
    // Every wrapped line is on top, above the items inside.
    for (const line of await lines(editor)) {
      assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".label-editor"),
        [(line.left + line.right) / 2, (line.top + line.bottom) / 2]), `${id} title editor is covered`);
    }
    await shot(`${id}-title-editing`);
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached" });
  }
});
