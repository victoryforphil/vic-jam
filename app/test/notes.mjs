// Run after npm run build. Uses a new browser profile, a loopback preview and a synthetic board.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { fileAction } from "./file-action.mjs";

const text = [
  "# Launch checklist", "", "Owner is the **release** group. See [the runbook](https://example.com/runbook) and [this](javascript:alert(1)).", "",
  "- [x] Freeze the schema", "- [ ] Warm the cache", "", "| Step | Time |", "| --- | --: |", "| Deploy | 10 min |", "| Verify | 5 min |", "",
  "<img src=x onerror=\"window.unsafe = true\">", "", "![private chart](https://example.com/chart.png)", "",
  ...Array.from({ length: 24 }, (_, i) => `Paragraph ${i + 1} keeps the document long enough to scroll.\n`),
].join("\n");
const shape = (id, x, y, label, extra) => ({ id, type: "box", x, y, width: 170, height: 90, label, fill: "#dbe9f6", ...extra });
const note = (id, x, y, width, height, view, extra) => ({ id, type: "note", x, y, width, height, label: "", view, ...extra });
const board = { formatVersion: 1, id: "synthetic-notes", title: "Synthetic notes", revision: 3, nodes: [
  shape("api", 0, 0, "API gateway"), shape("queue", 0, 230, "Job queue"),
  note("doc", 320, 0, 360, 330, "document", { notes: text }),
  note("title", -20, 380, 240, 40, "title", { notes: "## Retry policy\n\nThree tries, then park the job." }),
  note("icon", 200, 100, 40, 40, "icon", { notes: "Rate limits\n\n100 per second.", pinnedTo: "api" }),
], edges: [
  { id: "link", from: "api", fromSide: "right", to: "doc", toSide: "left", route: "bent", label: "" },
  { id: "flow", from: "api", fromSide: "bottom", to: "queue", toSide: "top", route: "bent", label: "" },
] };

test("floating notes switch views, open in the notes editor, pin, and survive losing their host", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: process.env.NOTES_SCHEME === "dark" ? "dark" : "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const failures = [], outside = [];
  page.on("pageerror", error => failures.push(String(error)));
  const origin = server.resolvedUrls.local[0];
  page.on("request", request => { if (!request.url().startsWith(origin) && !/^(data|blob):/.test(request.url())) outside.push(request.url()); });
  await page.goto(origin);
  await page.waitForSelector(".canvas:focus");
  const chooser = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await chooser).setFiles({ name: "notes.vicjam.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(board)) });

  const item = id => page.locator(`.shape[data-item="${id}"]`);
  const place = id => item(id).evaluate(el => [el.style.transform, el.style.width, el.style.height].join(" "));
  const bar = page.getByRole("group", { name: "Note actions" });
  const press = key => page.keyboard.press(key);
  const shot = name => process.env.NOTES_SHOTS ? page.screenshot({ path: `${process.env.NOTES_SHOTS}/${name}.png` }) : undefined;
  const drag = async (id, dx, dy) => {
    const box = await item(id).boundingBox();
    await page.mouse.move(box.x + 12, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 12 + dx, box.y + 12 + dy, { steps: 5 });
    await page.mouse.up();
  };

  // The embedded document renders safely and scrolls once it is selected.
  const reader = item("doc").locator(".note-document");
  await reader.waitFor();
  assert.equal(await reader.getByRole("heading", { name: "Launch checklist" }).count(), 1);
  assert.equal(await reader.locator("table td").count(), 4);
  assert.deepEqual(await reader.locator("a").evaluateAll(links => links.map(link => link.getAttribute("href"))), ["https://example.com/runbook"]);
  assert.equal(await reader.locator("img, script, iframe").count(), 0);
  assert.equal(await page.evaluate(() => window.unsafe), undefined);
  const head = await item("doc").locator(".note-head > span").boundingBox();
  await page.mouse.click(head.x + 4, head.y + 4);
  await bar.waitFor();
  await shot("document");
  const scroller = item("doc").locator(".note-scroll"), camera = () => page.locator(".world").evaluate(el => el.style.transform);
  const still = await camera(), area = await scroller.boundingBox();
  await page.mouse.move(area.x + 60, area.y + 80);
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(() => document.querySelector('[data-item="doc"] .note-scroll').scrollTop > 0);
  assert.equal(await camera(), still, "the board stays while the note scrolls");

  // One item in three views. The size comes back, and each switch is one undo step.
  const full = await place("doc");
  const view = name => bar.getByRole("radio", { name }).locator("..").click();
  await view("Icon");
  assert.equal(await item("doc").evaluate(el => el.offsetWidth), 40);
  assert.equal(await page.locator(".resize-handle").count(), 0);
  await view("Title");
  assert.equal(await item("doc").locator(".note-title").innerText(), "Launch checklist");
  await view("Document");
  assert.equal(await place("doc"), full);
  for (let i = 0; i < 3; i++) await press("Control+z");
  assert.equal(await place("doc"), full);
  assert.equal(await page.locator(".wires .line").count(), 2);

  // Pin by pressing an item. The note follows it, stays where it was on unpin, and outlives it.
  await item("title").click();
  await page.locator(".notes").waitFor();
  await page.getByRole("button", { name: "Close notes" }).click();
  await bar.getByRole("button", { name: "Pin to an item" }).click();
  await page.getByText("Click the item this note should move with").waitFor();
  const queue = await item("queue").boundingBox();
  await page.mouse.move(queue.x + 30, queue.y + 30);
  assert.equal(await page.locator(".pin-aim").getAttribute("data-item"), "queue");
  await page.mouse.click(queue.x + 30, queue.y + 30);
  await bar.getByRole("button", { name: "Unpin from Job queue" }).waitFor();
  await shot("pinned");
  const before = await item("title").boundingBox();
  await press("Escape");
  await drag("queue", 0, 60);
  const after = await item("title").boundingBox();
  assert.ok(Math.abs(after.y - before.y - 60) < 8 && Math.abs(after.x - before.x) < 8, `${before.y} → ${after.y}`);
  await press("Delete");
  assert.equal(await item("queue").count(), 0);
  assert.equal(await item("title").count(), 1);
  assert.doesNotMatch(await item("title").getAttribute("aria-label"), /Pinned/);
  await press("Control+z");
  assert.match(await item("title").getAttribute("aria-label"), /Retry policy\. Pinned to Job queue/);

  // Place one from the keyboard and write in the section notes editor. The card shows the same text.
  await press("Escape");
  await press("Shift+N");
  await press("Enter");
  const editor = page.getByRole("textbox", { name: /^Notes for/ });
  await editor.click();
  await page.keyboard.type("# Fresh idea");
  await press("Enter");
  await page.keyboard.type("Written once.");
  const fresh = page.locator('.shape.note[aria-label^="Note: Fresh idea"]');
  await fresh.locator(".note-document").getByText("Written once.").waitFor();
  assert.equal(await page.locator(".notes h2").innerText().then(value => value.replace(/\s+/g, " ")), "Note: Fresh idea");
  assert.equal(await page.getByRole("button", { name: /Export ZIP|Link Notion/ }).count(), 0);
  await shot("editing");
  await page.getByRole("button", { name: "Markdown source" }).click();
  const source = page.getByRole("textbox", { name: /^Markdown for/ });
  assert.match(await source.innerText(), /# Fresh idea\s+Written once\./);
  await source.getByText("Written once.").click();
  await press("End");
  await page.keyboard.type(" Twice.");
  await fresh.getByText("Written once. Twice.").waitFor();

  // Undo takes the new note away and redo returns it with its text. A reload keeps everything.
  await page.getByRole("button", { name: "Close notes" }).click();
  await press("Control+z");
  assert.equal(await fresh.count(), 0);
  await press("Control+Shift+z");
  await fresh.getByText("Written once. Twice.").waitFor();
  await page.waitForFunction(() => document.body.innerText.includes("Saved locally"));
  await page.reload();
  await fresh.getByText("Written once. Twice.").waitFor();
  assert.match(await item("icon").getAttribute("aria-label"), /Pinned to API gateway/);
  assert.deepEqual(failures, []);
  assert.deepEqual(outside, []);
});

test("a review link opens on its note, read-only, with the text beside an icon", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  // Stands in for the board service, which the preview does not run.
  await page.route("**/api/boards/**", route => route.fulfill({ json: { board } }));
  const link = `${server.resolvedUrls.local[0]}#view=${board.id}.${"a".repeat(64)}`;
  await page.goto(link + "&at=icon");
  const panel = page.locator(".notes");
  await panel.getByText("100 per second.").waitFor();
  await page.getByRole("group", { name: "Linked note" }).getByText("Rate limits").waitFor();
  assert.equal(await panel.locator("[contenteditable=true]").count(), 0);
  await page.getByRole("button", { name: "Close notes" }).click();
  await page.getByRole("button", { name: "Whole board" }).click();
  await page.getByRole("button", { name: "Open note: Retry policy" }).click();
  await panel.getByText("Three tries, then park the job.").waitFor();
  await page.getByRole("button", { name: "Close notes" }).click();

  await page.goto("about:blank");
  await page.goto(link + "&at=doc");
  const scroller = page.locator('[data-item="doc"] .note-scroll');
  await scroller.locator(".note-document").waitFor();
  assert.equal(await panel.count(), 0, "a document already shows its text");
  await scroller.hover();
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(() => document.querySelector('[data-item="doc"] .note-scroll').scrollTop > 0);
  assert.equal(await page.locator(".port, .resize-handle, .note-card [contenteditable]").count(), 0);
});

// Issue #247: loading a note is not an edit, so undo has nothing to take back.
for (const [kind, first, second] of [
  ["section", { type: "section", label: "Alpha" }, { type: "section", label: "Beta" }],
  ["floating", { type: "note", label: "", view: "title" }, { type: "note", label: "", view: "title" }],
]) test(`undo in ${kind} notes stops at the loaded text`, async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  const text = { first: "# Runbook\n\nRestart the relay.\n\n- [ ] Check the log", second: "# Other\n\nSecond text." };
  const place = kind === "section" ? { y: 0, width: 340, height: 260 } : { y: 0, width: 240, height: 40 };
  const saved = { formatVersion: 1, id: "undo-" + kind, title: "Synthetic undo", revision: 1, edges: [], nodes: [
    { id: "first", x: 0, ...place, ...first, notes: text.first }, { id: "second", x: 420, ...place, ...second, notes: text.second }] };
  const chooser = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await chooser).setFiles({ name: "undo.vicjam.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
  const stored = id => page.evaluate(([board, node]) =>
    JSON.parse(localStorage["vic-jam:board:" + board]).nodes.find(item => item.id === node).notes, [saved.id, id]);
  const item = id => page.locator(`.shape[data-item="${id}"]`);
  const blocks = page.locator(".notes-blocks [contenteditable=true]").first();
  const undo = async times => {
    for (let i = 0; i < times; i++) await page.keyboard.press("ControlOrMeta+z");
    await page.waitForTimeout(600); // Longer than the save delay for typed notes.
  };
  async function open(id, words) {
    await page.locator(".canvas").focus();
    await page.keyboard.press("Shift+Digit1"); // Opening the other note can pan this one out of view.
    const box = await item(id).boundingBox();
    await page.mouse.click(box.x + 14, box.y + 12);
    await page.keyboard.press("n");
    await blocks.getByText(words).waitFor();
    await blocks.getByText(words).click();
  }

  await open("first", "Restart the relay.");
  await undo(3);
  assert.equal(await stored("first"), text.first);
  await page.keyboard.type("extra");
  await page.waitForTimeout(600);
  assert.match(await stored("first"), /extra/);
  await undo(6);
  assert.match(await stored("first"), /Runbook[^]*Restart the relay\.\n[^]*Check the log/);
  assert.doesNotMatch(await stored("first"), /extra/);

  // Text written as Markdown is the new starting point after the switch back.
  await page.getByRole("button", { name: "Markdown source" }).click();
  const source = page.locator(".notes-doc[data-raw] [contenteditable=true]");
  await source.getByText("Check the log").click();
  await page.keyboard.type("clock");
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Markdown source" }).click();
  await blocks.getByText("clock").click();
  await undo(6);
  assert.match(await stored("first"), /Runbook[^]*Restart the relay\.[^]*clock/);

  await open("second", "Second text.");
  await undo(4);
  assert.equal(await stored("second"), text.second);
  await open("first", "clock");
  await undo(4);
  assert.match(await stored("first"), /Restart the relay\.[^]*clock/);
});

// Issues #254, #270 and #271: tables keep words whole, the block menu names every block, and a short window
// keeps the text inside the panel.
test("note tables, block names and short windows stay readable", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  const shot = name => process.env.NOTES_SHOTS ? page.screenshot({ path: `${process.env.NOTES_SHOTS}/${name}.png` }) : undefined;
  const wide = "| Service | Owner | Status | Latency | Region | Updated |\n| - | - | - | - | - | - |\n| Gateway | Platform | Healthy | 120 ms | eu-west | Monday |\n\n" + "a".repeat(120);
  const blocks = ["Plain words", "# Head", "- Bullet", "1. Number", "- [ ] Todo", "> Said", "```text\ncode\n```", "| Cell |\n| --- |\n| 1 |"];
  const saved = { formatVersion: 1, id: "readable", title: "Synthetic readability", revision: 1, edges: [], nodes: [
    { id: "part", type: "section", label: "Alpha", x: 0, y: 0, width: 340, height: 260, notes: blocks.join("\n\n") },
    note("wide", 380, 0, 320, 260, "document", { notes: wide }),
  ] };
  const chooser = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await chooser).setFiles({ name: "readable.vicjam.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });

  // A wide table scrolls inside the note. Words stay whole and the board stays still.
  const card = page.locator('.shape[data-item="wide"]');
  await card.locator(".note-head > span").click();
  const scroller = card.locator(".note-scroll");
  await card.locator("table").waitFor();
  // No part of a word is on two lines. A hyphen stays a normal place to break.
  const split = await card.locator("th, td").evaluateAll(cells => cells.flatMap(cell => {
    const text = cell.firstChild, range = document.createRange();
    return [...text.textContent.matchAll(/[^\s-]+/g)].filter(word => {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      return range.getClientRects().length > 1;
    }).map(word => word[0]);
  }));
  assert.deepEqual(split, []);
  assert.ok(await scroller.evaluate(el => el.scrollWidth > el.clientWidth));
  assert.ok(await card.locator("p").evaluate(el => el.scrollWidth <= el.closest(".note-scroll").clientWidth && el.offsetHeight > 40), "long words wrap");
  const camera = () => page.locator(".world").evaluate(el => el.style.transform), still = await camera();
  await scroller.hover();
  await page.mouse.wheel(60, 0);
  await page.waitForFunction(() => document.querySelector('[data-item="wide"] .note-scroll').scrollLeft > 0);
  assert.equal(await camera(), still);
  await shot("table");

  // Every block type has a readable name.
  await page.keyboard.press("Escape");
  await page.locator(".canvas").focus();
  const part = await page.locator('.shape[data-item="part"]').boundingBox();
  await page.mouse.click(part.x + 14, part.y + 12);
  await page.keyboard.press("n");
  const editor = page.locator(".notes-blocks [contenteditable=true]").first();
  const menu = page.locator(".notes-inline-tools > .mantine-Button-root");
  const names = [["Plain words", "Paragraph"], ["Head", "Heading 1"], ["Bullet", "Bulleted list"], ["Number", "Numbered list"],
    ["Todo", "Task list"], ["Said", "Quote"], ["code", "Code block"], ["Cell", "Table"]];
  for (const [words, name] of names) {
    await editor.getByText(words, { exact: true }).click();
    await page.waitForFunction(value => document.querySelector(".notes-inline-tools > .mantine-Button-root")?.textContent === value, name);
  }
  await editor.getByText("Todo", { exact: true }).click();
  await menu.click();
  await shot("block-menu");
  await menu.click();
  await page.getByRole("menu").waitFor({ state: "hidden" });

  // In a short window the text scrolls above the footer, with at least three lines in view.
  for (const [width, height] of [[640, 400], [780, 360], [980, 500], [1280, 400], [414, 896]]) {
    await page.setViewportSize({ width, height });
    await editor.getByText("Plain words", { exact: true }).click();
    const layout = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      return { text: box(".notes-blocks-scroll"), live: box(".notes-live"), footer: box(".notes footer"), panel: box(".notes") };
    });
    await shot(`short-${width}x${height}`);
    const at = `${width}×${height} ${JSON.stringify(layout)}`;
    assert.ok(layout.text.bottom <= layout.footer.top + 0.5, at);
    assert.ok(layout.footer.bottom <= layout.panel.bottom + 0.5, at);
    assert.ok(layout.text.height >= 66, at);
    assert.ok(layout.text.bottom <= layout.live.bottom + 0.5 && layout.live.bottom <= layout.footer.top + 0.5, at);
  }
});
