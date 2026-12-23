// Run after npm run build. Placement of the selection tools on a synthetic board.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const box = (id, x, y, label, more) => ({ id, type: "box", x, y, width: 180, height: 90, label, fill: "#dcecff", ...more });
const board = {
  formatVersion: 1, id: "selection-tools", title: "Selection tools", revision: 0,
  nodes: [
    box("a", 620, 170, "Intake"),
    box("b", 620, 470, "Review"),
    box("corner", 20, 70, "Corner"),
    box("low", 1240, 700, "Low"),
    box("note", 90, 560, "A sticky line", { type: "text", fill: undefined, width: 180, height: 40 }),
    box("card", 940, 420, "https://example.org/notes", { type: "link", fill: undefined, width: 300, height: 90 }),
    box("area", 940, 130, "Area", { type: "section", width: 340, height: 220, notes: "Synthetic notes." }),
    box("outer", 240, 160, "Outer section", { type: "section", width: 280, height: 300 }),
    box("inner", 260, 200, "Inner", { type: "section", width: 240, height: 200, parentId: "outer" }),
    box("sheet", 560, 660, "", { type: "table", fill: undefined, width: 360, height: 120, header: true,
      cells: [["Step", "Owner"], ["Intake", "Ops"]] }),
  ],
  edges: [{ id: "e", from: "a", fromSide: "bottom", to: "b", toSide: "top", route: "bent", label: "submit for review" }],
};

async function openBoard(t, viewport = { width: 1440, height: 900 }) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(5000);
  await page.route("https://**", route => route.abort());
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  await page.evaluate(data => {
    localStorage.setItem("vic-jam:board:" + data.id, JSON.stringify(data));
    localStorage.setItem("vic-jam:last-board", data.id);
  }, board);
  await page.reload();
  await page.getByText("Review", { exact: true }).waitFor();
  const item = id => page.locator(`.shape[data-item="${id}"]`);
  const rect = async target => (typeof target === "string" ? page.locator(target).first() : target).boundingBox();
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const select = async id => {
    await page.keyboard.press("Escape");
    const at = await item(id).boundingBox();
    await page.mouse.click(at.x + 12, at.y + 8);
    await frames();
  };
  const bars = async () => {
    const found = [];
    for (const bar of await page.locator(".formatting, .colors, .link-actions, .image-actions, .align-actions").all()) {
      if (await bar.isVisible()) found.push(await bar.boundingBox());
    }
    return found;
  };
  return { page, item, rect, select, bars, frames };
}

const bottom = r => r.y + r.height;
const middle = r => r.x + r.width / 2;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < bottom(b) && b.y < bottom(a);

/** The tools sit together just above the item, centered on it, clear of the top port. */
function assertAbove(tools, target, zoom = 1) {
  assert.ok(tools.length, "tools are visible");
  const lowest = Math.max(...tools.map(bottom));
  const gap = target.y - lowest;
  assert.ok(gap >= 25 * zoom && gap <= Math.max(36, 25 * zoom + 8) + 3, `gap ${gap}`);
  for (const tool of tools) assert.ok(Math.abs(middle(tool) - middle(target)) < 2, "centered on the item");
}

/** The tools form a row just above the bottom dock and stay inside the visible width. */
async function assertDocked(tools, rect, across = 1440) {
  const dock = await rect(".compact-tools, .tools");
  assert.ok(tools.length, "tools are visible");
  const gap = dock.y - Math.max(...tools.map(bottom));
  assert.ok(gap >= 7 && gap <= 9, `dock gap ${gap}`);
  for (const tool of tools) assert.ok(tool.x >= 0 && tool.x + tool.width <= across);
}

test("tools follow each kind of item and never jump to an unrelated label", async t => {
  const { page, item, rect, select, bars } = await openBoard(t);
  for (const id of ["b", "note", "card", "sheet"]) {
    await select(id);
    assertAbove(await bars(), await rect(item(id)));
  }
  await select("b");
  assert.equal((await bars()).length, 2, "text and shape tools travel together");
  await page.keyboard.press("Escape");
  await page.mouse.click(570, 390);
  assert.equal((await bars()).length, 0, "deselection removes them");

  await select("a");
  await page.keyboard.down("Shift");
  const second = await rect(item("b"));
  await page.mouse.click(second.x + 12, second.y + 8);
  await page.keyboard.up("Shift");
  assertAbove(await bars(), await rect(item("a")));
});

test("without room above, one row waits just over the dock", async t => {
  const { item, rect, select, bars } = await openBoard(t);
  await select("corner");
  const tools = await bars();
  await assertDocked(tools, rect);
  assert.ok(Math.abs(bottom(tools[0]) - bottom(tools[1])) < 1, "one row");
  assert.ok(!overlaps(tools[0], tools[1]));
  for (const tool of tools) assert.ok(!overlaps(tool, await rect(item("corner"))));

  // Above this nested section sits its parent's title row.
  await select("inner");
  await assertDocked(await bars(), rect);

  await select("low");
  const low = await rect(item("low"));
  const near = await bars();
  assert.ok(Math.max(...near.map(bottom)) < low.y);
  for (const tool of near) assert.ok(tool.x + tool.width <= 1440, "clamped at the right edge");
});

test("tools track zoom and pan, and hide with an offscreen selection", async t => {
  const { page, item, rect, select, bars, frames } = await openBoard(t);
  await select("b");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await frames();
  const zoomed = await rect(item("b"));
  assert.ok(zoomed.width > 220);
  assertAbove(await bars(), zoomed, zoomed.width / 180);

  await page.mouse.move(400, 300);
  await page.mouse.wheel(120, 40);
  await frames();
  assertAbove(await bars(), await rect(item("b")), zoomed.width / 180);
  await page.mouse.wheel(3000, 0);
  await frames();
  assert.equal((await bars()).length, 0, "no tools for an offscreen item");
});

test("notes, the font menu, inline editing and connectors keep working", async t => {
  const { page, item, rect, select, bars, frames } = await openBoard(t);
  await select("b");
  await page.getByRole("button", { name: "Font and size" }).click();
  const menu = await rect(page.getByRole("dialog", { name: "Font and size" }));
  assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 1440 && bottom(menu) <= 900);
  assert.ok(!overlaps(menu, await rect(item("b"))), "the preview stays visible");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Bold", exact: true }).click();
  assert.equal(await page.locator(".canvas:focus, .formatting :focus").count(), 1);
  assertAbove(await bars(), await rect(item("b")));

  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Edit label" }).waitFor();
  await frames();
  assertAbove(await bars(), await rect(item("b")));
  await page.keyboard.press("Alt+F10");
  assert.equal(await page.locator(".inline-tools :focus").count(), 1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Escape");
  await page.getByText("submit for review", { exact: true }).click();
  const inspector = await rect(".connector-inspector");
  assert.ok(bottom(inspector) < (await rect(page.getByText("submit for review", { exact: true }))).y);
  assert.equal(await page.locator(".formatting").count(), 0, "the connector keeps its own bar");

  await select("area");
  const title = await rect(item("area").locator(".section-title"));
  await page.mouse.move(title.x + 5, title.y + 5);
  await item("area").locator(".note-tab").click();
  await page.locator(".notes").waitFor();
  await frames();
  const panel = await rect(".notes");
  const tools = await bars();
  assert.ok(tools.length);
  for (const tool of tools) assert.ok(tool.x >= 0 && tool.x + tool.width <= panel.x, "clear of notes");
});

test("an image keeps its tools nearby and a narrow window keeps them on screen", async t => {
  const { page, item, rect, select, bars, frames } = await openBoard(t);
  await page.mouse.move(400, 420);
  await page.locator(".canvas").focus();
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 140;
    canvas.getContext("2d").fillRect(0, 0, 240, 140);
    const data = new DataTransfer();
    data.items.add(new File([await new Promise(done => canvas.toBlob(done))], "synthetic.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.activeElement.dispatchEvent(event);
  });
  const image = page.locator(".shape.image");
  await image.locator("img").waitFor();
  await frames();
  const picture = await rect(image);
  const [actions] = await bars();
  assert.ok(bottom(actions) < picture.y && picture.y - bottom(actions) < 60);
  const frame = page.getByRole("button", { name: "Frame", exact: true });
  const toggle = await rect(frame);
  await frame.click();
  await frames();
  assert.deepEqual(await rect(frame), toggle, "the toggle stays under the pointer");

  await page.setViewportSize({ width: 390, height: 844 });
  await frames();
  await select("note");
  const tools = await bars();
  assert.ok(tools.length);
  for (const tool of tools) assert.ok(tool.x >= 0 && tool.x + tool.width <= 390);
  assertAbove(tools, await rect(item("note")));
});

test("tools can always sit in one row over the dock, for items, connectors and label editing", async t => {
  const { page, item, rect, select, bars, frames } = await openBoard(t);
  const saved = () => page.evaluate(() => localStorage.getItem("vic-jam:board:selection-tools"));
  const command = async name => {
    await page.locator(".canvas").focus();
    await page.keyboard.press("k");
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await frames();
  };
  const chrome = async () => Promise.all([".undo", ".zoom", ".compact-tools"].map(name => rect(name)));
  const clearOfChrome = async tools => {
    for (const tool of tools) for (const fixed of await chrome()) assert.ok(!overlaps(tool, fixed), JSON.stringify({ tool, fixed }));
  };
  const connector = page.getByText("submit for review", { exact: true });
  const before = await saved();
  await select("b");
  assertAbove(await bars(), await rect(item("b")));
  await command("selection tools above tool dock");
  await assertDocked(await bars(), rect);
  await command("selection tools near selection");
  assertAbove(await bars(), await rect(item("b")));
  await command("selection tools above tool dock");
  assert.equal(await saved(), before, "the drawing is untouched");

  await page.reload();
  await page.getByText("Review", { exact: true }).waitFor();
  const lines = [];
  for (const id of ["b", "a", "note", "card", "sheet", "area"]) {
    await select(id);
    const tools = await bars();
    await assertDocked(tools, rect);
    await clearOfChrome(tools);
    lines.push(Math.round(Math.max(...tools.map(bottom))));
    assert.ok(Math.abs((Math.min(...tools.map(tool => tool.x)) + Math.max(...tools.map(tool => tool.x + tool.width))) / 2 - 720) < 2, `${id} centered`);
  }
  await select("b");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Edit label" }).waitFor();
  await frames();
  await assertDocked(await bars(), rect);
  await page.keyboard.press("Alt+F10");
  assert.equal(await page.locator(".inline-tools :focus").count(), 1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await frames();
  assert.equal((await bars()).length, 0, "deselection removes the row");
  assert.ok(await page.locator(".compact-tools").isVisible());

  await connector.click();
  await frames();
  const inspector = await rect(".connector-inspector");
  await assertDocked([inspector], rect);
  await clearOfChrome([inspector]);
  lines.push(Math.round(bottom(inspector)));
  assert.equal(new Set(lines).size, 1, `one shared line: ${lines}`);
  await page.getByRole("button", { name: /^Stroke/ }).click();
  const panel = await rect(".connector-inspector :popover-open");
  assert.ok(bottom(panel) <= inspector.y, "panels open upward");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit label" }).click();
  await page.locator(".inline-tools .formatting").waitFor();
  await frames();
  await assertDocked(await bars(), rect);
  await page.getByRole("button", { name: "Font and size" }).click();
  const menu = await rect(page.getByRole("dialog", { name: "Font and size" }));
  assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 1440 && bottom(menu) <= 900);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.mouse.click(570, 390);
  await frames();
  assert.equal(await page.locator(".connector-inspector, .formatting").count(), 0);

  await select("area");
  await item("area").locator(".note-tab").click();
  await page.locator(".notes").waitFor();
  await frames();
  // Beside notes, undo and zoom stack over the dock. The row clears them too.
  const beside = await bars(), notes = await rect(".notes");
  assert.ok(beside.length);
  await clearOfChrome(beside);
  for (const tool of beside) assert.ok(tool.x >= 0 && tool.x + tool.width <= notes.x);
  await page.keyboard.press("Escape");

  // The same stack in a smaller window. Every kind of bar still shares one line.
  await page.setViewportSize({ width: 1120, height: 700 });
  await page.reload();
  await page.getByText("Review", { exact: true }).waitFor();
  await select("b");
  const shared = [Math.max(...(await bars()).map(bottom))];
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Edit label" }).waitFor();
  await frames();
  shared.push(Math.max(...(await bars()).map(bottom)));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await connector.click();
  await frames();
  shared.push(bottom(await rect(".connector-inspector")));
  assert.ok(Math.max(...shared) - Math.min(...shared) < 1.5, `one line: ${shared}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByText("Review", { exact: true }).waitFor();
  await select("note");
  const narrow = await bars();
  assert.ok(narrow.length);
  await clearOfChrome(narrow);
  for (const tool of narrow) assert.ok(tool.x >= 0 && tool.x + tool.width <= 390);
  assert.ok(Math.max(...narrow.map(bottom)) > 600, "over the dock");
});

test("a narrow phone keeps every drawing tool in order, at a size a finger can hit", async t => {
  const { page } = await openBoard(t, { width: 360, height: 740 });
  const keys = await page.locator(".compact-tools .iu-toolbar-group > button").evaluateAll(buttons =>
    buttons.map(button => ({ label: button.getAttribute("aria-label"), ...button.getBoundingClientRect().toJSON() })));
  assert.equal(keys.length, 14);
  for (const key of keys) assert.ok(key.width >= 40 && key.height >= 40, `${key.label} ${key.width} × ${key.height}`);
  const read = [...keys].sort((a, b) => a.y - b.y || a.x - b.x);
  assert.deepEqual(read.map(key => key.label), keys.map(key => key.label), "reading order");
  assert.equal(new Set(keys.map(key => Math.round(key.y))).size, 2);
  const zoom = await page.getByRole("button", { name: "Fit board", exact: true }).boundingBox();
  assert.ok(bottom(zoom) <= Math.min(...keys.map(key => key.y)), "zoom row clears the dock");
});

test("tools kept over the dock never cover the save status", async t => {
  const { page, item, rect, bars, frames } = await openBoard(t);
  await page.evaluate(() => localStorage.setItem("vic-jam:selection-tools", "dock"));
  await page.reload();
  await page.getByText("Review", { exact: true }).waitFor();
  for (const [width, height] of [[360, 740], [768, 1024], [983, 700]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Fit board", exact: true }).click();
    for (const long of [false, true]) {
      await page.keyboard.press("Escape");
      // Stands in for Offline and Sync error, which use the same place.
      if (long) await page.locator(".compact-status").evaluate(el => el.textContent = "Sync error: changes are kept on this device");
      // Inside the frame: its title would open Notes, which hides the status.
      const area = await rect(item("area"));
      await page.mouse.click(area.x + area.width * .75, area.y + area.height * .75);
      await frames();
      const status = await rect(".compact-status");
      const tools = await bars();
      assert.ok(tools.length, "tools are visible");
      for (const tool of tools) assert.ok(!overlaps(tool, status), `${width}: ${JSON.stringify({ tool, status })}`);
    }
    // A connector has its own bar, which the same setting keeps over the dock.
    await page.keyboard.press("Escape");
    await page.locator('.edge-label[data-item="e"]').click();
    await frames();
    assert.ok(!overlaps(await rect(".connector-inspector"), await rect(".compact-status")), `${width}: connector`);
  }
});

test("Appearance stays inside a window that narrows under it", async t => {
  const { page, item, rect, frames } = await openBoard(t, { width: 1280, height: 800 });
  const at = await rect(item("low"));
  await page.mouse.click(at.x + 20, at.y + 20);
  await frames();
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  const panel = page.locator(".iu-toolbar-popover:popover-open");
  await panel.waitFor();
  for (const [width, height] of [[600, 480], [360, 740], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await frames();
    const box = await panel.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && bottom(box) <= height,
      `${width} × ${height}: ${JSON.stringify(box)}`);
  }
});

test("a right click inside a section acts on it, as a left click does", async t => {
  const { page, item, rect } = await openBoard(t);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const menu = page.getByRole("menu", { name: "Section actions" });
  const selected = () => page.locator(".shape.selected").evaluateAll(shapes => shapes.map(shape => shape.dataset.item));
  const entry = name => menu.getByRole("menuitem", { name: new RegExp(`^${name}`) });
  const outer = await rect(item("outer"));
  const inner = await rect(item("inner"));
  const inside = { x: inner.x + 120, y: inner.y + 130 };
  for (const [at, id] of [[{ x: outer.x + 100, y: bottom(outer) - 30 }, "outer"], [inside, "inner"]]) {
    for (const button of ["left", "right"]) {
      await page.keyboard.press("Escape");
      await page.mouse.click(at.x, at.y, { button });
      assert.deepEqual(await selected(), [id], `${button} click`);
    }
    for (const name of ["Rename section", "Add notes", "Save as PNG", "Paste"]) assert.ok(await entry(name).isVisible(), name);
    await page.keyboard.press("Escape");
  }
  await page.mouse.click(inside.x, inside.y, { button: "right" });
  await entry("Copy").first().click();
  await page.mouse.click(inside.x + 40, inside.y + 20, { button: "right" });
  await entry("Paste").click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("vic-jam:board:selection-tools")).nodes.length > 10);
  const pasted = await rect(".shape.selected");
  // Canvas copies land a 24 px step from the pointer.
  assert.ok(Math.abs(middle(pasted) - (inside.x + 64)) < 3 && Math.abs(pasted.y + pasted.height / 2 - (inside.y + 44)) < 3,
    `pasted at the pointer ${JSON.stringify(pasted)}`);
});
