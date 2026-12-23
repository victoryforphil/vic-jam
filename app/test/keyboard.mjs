// Run from app after npm run build: node test/keyboard.mjs
// Keyboard focus, selection tools, handles and connector names on a synthetic board.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const shots = process.env.KEYBOARD_SHOTS;
const box = (id, x, y, label, more) => ({ id, type: "box", x, y, width: 160, height: 80, label, fill: "#dcecff", ...more });
const line = (id, from, to, label = "", more) => ({ id, from, to, route: "bent", label,
  ...typeof from === "string" && { fromSide: "right" }, ...typeof to === "string" && { toSide: "left" }, ...more });
const board = {
  formatVersion: 1, id: "synthetic-keyboard", title: "Keyboard", revision: 0,
  nodes: [box("a", 0, 0, "Gateway"), box("b", 1100, 160, "Worker"), box("c", 500, 330, "Audit"),
    box("g1", 0, 330, "Queue", { groupId: "pair" }), box("g2", 220, 330, "Cache", { groupId: "pair" })],
  edges: [line("plain", "a", "b"), line("named", "a", "c", "Send\njob"), line("open", "c", { x: 900, y: 420 })],
};

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => { await browser?.close(); await server?.close(); });

/** One of every other kind of item that has tools. */
const kinds = {
  ...board, id: "synthetic-kinds", edges: [line("yarn", "text", "sheet", "", { route: "yarn" })],
  nodes: [
    box("area", 0, 0, "Area", { type: "section", width: 300, height: 200 }),
    box("text", 360, 0, "A line", { type: "text", fill: undefined, height: 40 }),
    box("memo", 360, 80, "", { type: "note", fill: undefined, width: 260, height: 130, view: "document", notes: "Synthetic" }),
    box("sheet", 0, 260, "", { type: "table", fill: undefined, width: 360, height: 120, header: true, cells: [["Step", "Owner"], ["Intake", "Ops"]] }),
    box("code", 420, 260, "", { type: "code", fill: undefined, width: 440, height: 220, source: "let x = 1;", language: "javascript" }),
    box("link", 680, 0, "https://example.org/notes", { type: "link", fill: undefined, width: 300, height: 90 }),
  ],
};

async function open(t, data = board) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  t.after(() => context.close());
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(String(error)));
  t.after(() => assert.deepEqual(errors, []));
  await page.route("https://**", route => route.abort());
  await page.addInitScript(data => {
    if (localStorage.getItem("vic-jam:last-board") === data.id) return;
    localStorage.setItem("vic-jam:board:" + data.id, JSON.stringify(data));
    localStorage.setItem("vic-jam:last-board", data.id);
  }, data);
  await page.goto(server.resolvedUrls.local[0]);
  const item = id => page.locator(`.shape[data-item="${id}"]`), hit = id => page.locator(`[data-item="${id}"] > .hit`);
  await item(data.nodes[0].id).waitFor();
  const press = async (key, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); };
  const saved = async () => {
    await page.waitForTimeout(150);
    return page.evaluate(() => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));
  };
  return {
    page, item, hit, press, saved,
    edge: async id => (await saved()).edges.find(edge => edge.id === id),
    click: async id => { const at = await item(id).boundingBox(); await page.mouse.click(at.x + 12, at.y + 10); },
    focused: () => page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    chosen: () => page.evaluate(() => [...document.querySelectorAll(".shape.selected, .chosen")].map(el => el.dataset.item).sort()),
    tabTo: async (target, key = "Tab") => {
      for (let i = 0; i < 40; i++) {
        if (await target.evaluate(el => el === document.activeElement)) return;
        await page.keyboard.press(key);
      }
      assert.fail("not reached with Tab");
    },
    inView: async target => {
      // Playwright's own box adds room for the joins of a wide stroke.
      const { left, top, right, bottom } = await target.evaluate(el => el.getBoundingClientRect().toJSON());
      return left >= 0 && top >= 0 && right <= 1280 && bottom <= 800;
    },
    scrolled: () => page.evaluate(() => [...document.querySelectorAll("html, body, #root, .jam, .canvas")].map(el => [el.scrollLeft, el.scrollTop]).flat().some(Boolean)),
  };
}

describe("canvas keyboard", { concurrency: 4 }, () => {
test("focus outside the view moves the camera and the next shape lands under the pointer", async t => {
  const { page, item, hit, press, saved, tabTo, inView, scrolled } = await open(t);
  // A focus that is already in view leaves the camera alone.
  const start = await item("a").boundingBox();
  await tabTo(item("a"));
  assert.deepEqual(await item("a").boundingBox(), start);
  await press("Escape");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  assert.equal(await inView(item("b")), false);
  await page.locator(".canvas").focus();
  await tabTo(item("b"));
  assert.equal(await inView(item("b")), true);
  assert.equal(await scrolled(), false);
  if (shots) await page.screenshot({ path: `${shots}/offscreen-focus.png` });
  await press("r");
  await page.mouse.click(1000, 500);
  await press("Escape", 2);
  assert.equal((await saved()).nodes.length, board.nodes.length + 1);
  const made = await item((await saved()).nodes.at(-1).id).boundingBox();
  assert.ok(Math.abs(made.x + made.width / 2 - 1000) < 2 && Math.abs(made.y + made.height / 2 - 500) < 2, JSON.stringify(made));
  // Connectors and their handles follow the same rule, in both directions.
  await page.locator(".canvas").focus();
  await tabTo(item("a"));
  assert.equal(await inView(item("a")), true);
  await tabTo(item("a").getByRole("button", { name: "Connect left" }));
  assert.equal(await inView(item("a").locator(".port.left")), true);
  await page.locator(".canvas").focus();
  await tabTo(hit("open"));
  assert.equal(await inView(hit("open")), true);
  assert.equal(await scrolled(), false);
});

test("Alt+F10 reaches the tools of any selection and Escape returns without changing it", async t => {
  const { page, item, click, press, saved, focused, chosen, tabTo } = await open(t);
  for (const id of ["a", "b"]) {
    await tabTo(item(id));
    await press("Alt+F10");
    assert.equal(await focused(), "Font and size");
    assert.deepEqual(await chosen(), [id]);
    if (shots && id === "a") await page.screenshot({ path: `${shots}/item-tools.png` });
    await press("Escape");
    assert.equal(await item(id).evaluate(el => el === document.activeElement), true);
    assert.deepEqual(await chosen(), [id]);
  }
  // An open menu closes first.
  await press("Alt+F10");
  await press("Enter");
  await page.getByRole("dialog", { name: "Font and size" }).waitFor();
  await press("Escape");
  assert.equal(await focused(), "Font and size");
  await press("Escape");
  assert.equal(await item("b").evaluate(el => el === document.activeElement), true);
  // Several items, then a whole group, keep every member.
  await click("a");
  await page.keyboard.down("Shift"); await click("c"); await page.keyboard.up("Shift");
  await press("Alt+F10");
  assert.equal(await page.locator(".align-actions :focus").count(), 1);
  assert.deepEqual(await chosen(), ["a", "c"]);
  await press("Escape");
  assert.deepEqual(await chosen(), ["a", "c"]);
  await press("Escape");
  await tabTo(item("g1"));
  assert.deepEqual(await chosen(), ["g1", "g2"]);
  await press("Alt+F10");
  assert.equal(await page.locator(".align-actions :focus").count(), 1);
  await press("Escape");
  assert.equal(await item("g1").evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await chosen(), ["g1", "g2"]);
  // The tools act on the item they were opened from.
  await press("Escape");
  await page.locator(".canvas").focus();
  await tabTo(item("a"));
  await press("Alt+F10");
  await tabTo(page.locator(".colors").getByRole("button", { name: "Delete", exact: true }));
  await press("Enter");
  assert.deepEqual((await saved()).nodes.map(node => node.id), ["b", "c", "g1", "g2"]);
  await press("?");
  await page.getByText("Tools of any selected item", { exact: true }).waitFor();
});

test("every kind of item has the same way to its tools and back", async t => {
  const { item, hit, press, chosen, page, tabTo } = await open(t, kinds);
  for (const id of ["yarn", "area", "text", "memo", "sheet", "code", "link"]) {
    const target = id === "yarn" ? hit(id) : item(id);
    await page.locator(".canvas").focus();
    await tabTo(target);
    // Tab through a table edits its cells, and the tools return a timer tick after the focus leaves.
    await page.locator(".formatting, .colors, .link-actions, .connector-inspector").first().waitFor();
    await press("Alt+F10");
    assert.equal(await page.locator(":is(.formatting, .colors, .link-actions, .connector-inspector) :focus").count(), 1, id);
    assert.deepEqual(await chosen(), [id]);
    await press("Escape");
    assert.equal(await target.evaluate(el => el === document.activeElement), true, id);
    assert.deepEqual(await chosen(), [id]);
  }
});

test("shortcuts work from a bend handle", async t => {
  const { page, hit, press, edge, chosen, tabTo } = await open(t);
  const bend = page.locator(".bend"), onBend = () => bend.evaluate(el => el === document.activeElement);
  // The handle comes just before the tools in the Tab order.
  const toBend = async () => { await press("Alt+F10"); await tabTo(bend, "Shift+Tab"); };
  await tabTo(hit("named"));
  await toBend();
  await press("Shift+ArrowRight");
  const moved = (await edge("named")).bendAt;
  assert.ok(moved);
  await press("Shift+R");
  assert.equal((await edge("named")).bendAt, undefined);
  assert.equal(await onBend(), true);
  await press("Control+z");
  assert.equal((await edge("named")).bendAt, moved);
  assert.equal(await onBend(), true);
  await press("Control+z");
  assert.equal((await edge("named")).bendAt, undefined);
  await press("Control+Shift+z");
  assert.equal((await edge("named")).bendAt, moved);
  assert.equal(await onBend(), true);
  await press("Escape");
  assert.equal(await hit("named").evaluate(el => el === document.activeElement), true);
  assert.deepEqual(await chosen(), ["named"]);
  await toBend();
  await press("Delete");
  assert.equal(await edge("named"), undefined);
  assert.equal(await page.locator(".canvas").evaluate(el => el === document.activeElement), true);
});

test("shortcuts work from a connect button, and Enter still connects", async t => {
  const { page, item, press, saved, tabTo } = await open(t);
  const port = item("c").getByRole("button", { name: "Connect bottom" });
  await tabTo(item("c"));
  await press("ArrowDown");
  assert.equal((await saved()).nodes.find(node => node.id === "c").y, 331);
  await tabTo(port);
  await press("Control+z");
  assert.equal((await saved()).nodes.find(node => node.id === "c").y, 330);
  assert.equal(await port.evaluate(el => el === document.activeElement), true);
  await press("Escape");
  assert.equal(await item("c").evaluate(el => el === document.activeElement), true);
  await tabTo(port);
  await press("Enter");
  await page.keyboard.type("Store");
  await press("Enter");
  const connected = await saved();
  assert.equal(connected.nodes.length, board.nodes.length + 1);
  assert.equal(connected.edges.at(-1).from, "c");
  await tabTo(item("c"));
  await tabTo(port);
  await press("Delete");
  assert.equal((await saved()).nodes.some(node => node.id === "c"), false);
});

test("connector names say both ends", async t => {
  const { hit } = await open(t);
  assert.deepEqual(await Promise.all(["plain", "named", "open"].map(id => hit(id).getAttribute("aria-label"))),
    ["Connector from Gateway to Worker", "Connector Send job, from Gateway to Audit", "Connector from Audit to open end"]);
});
});
