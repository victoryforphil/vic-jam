// Run after npm run build. Real touch input through the Chrome protocol, on synthetic boards in new browser contexts.
// Set SHOTS to a folder to save review screenshots there.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const box = (id, x, y, label, more) => ({ id, type: "box", x, y, width: 140, height: 80, label, fill: "#dcecff", ...more });
const board = {
  formatVersion: 1, id: "touch", title: "Touch", revision: 0,
  nodes: [
    box("a", 0, 0, "Intake"), box("b", 200, 0, "Review"),
    box("memo", 0, 340, "", { type: "note", fill: undefined, width: 340, height: 160, view: "document",
      notes: Array.from({ length: 30 }, (_, i) => `Synthetic line ${i}`).join("\n\n") }),
  ],
  edges: [{ id: "e", from: "a", fromSide: "right", to: "b", toSide: "left", route: "bent", label: "" }],
};

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function open(t, viewport = { width: 414, height: 896 }) {
  const context = await browser.newContext({ viewport, hasTouch: true, colorScheme: "light" });
  t.after(() => context.close());
  const page = await context.newPage(), failures = [];
  page.on("pageerror", error => failures.push(String(error)));
  t.after(() => assert.deepEqual(failures, []));
  page.setDefaultTimeout(5000);
  await page.route("https://**", route => route.abort());
  await page.addInitScript(data => {
    if (localStorage.getItem("vic-jam:last-board")) return;
    localStorage.setItem("vic-jam:board:" + data.id, JSON.stringify(data));
    localStorage.setItem("vic-jam:last-board", data.id);
  }, board);
  await page.goto(server.resolvedUrls.local[0] + "?local");
  await page.getByText("Review", { exact: true }).waitFor();
  const cdp = await context.newCDPSession(page);
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const touch = async (type, ...points) => {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await frames();
  };
  const cam = () => page.locator(".world").evaluate(el => {
    const { a, e, f } = new DOMMatrix(el.style.transform);
    return { zoom: a, x: e, y: f };
  });
  const saved = () => page.evaluate(() => {
    const { nodes, edges } = JSON.parse(localStorage.getItem("vic-jam:board:touch"));
    return { nodes, edges };
  });
  const canvas = page.locator(".canvas");
  /** Two fingers land one after the other, the first one drags a little before that, then they spread and shift. */
  async function pinch([x, y], { drag = 30, shift = [0, 0] } = {}) {
    await touch("touchStart", [x, y]);
    if (drag) await touch("touchMove", [x + drag, y + drag]);
    const from = await cam();
    const a = [x + drag, y + drag], b = [x + drag + 100, y + drag];
    await touch("touchStart", a, b);
    for (const step of [0.5, 1]) {
      await touch("touchMove", [a[0] - 50 * step + shift[0] * step, a[1] + shift[1] * step], [b[0] + 50 * step + shift[0] * step, b[1] + shift[1] * step]);
    }
    const to = await cam();
    return { from, to, middle: [x + drag + 50, y + drag] };
  }
  const near = (value, expected, message) => assert.ok(Math.abs(value - expected) < 0.6, `${message}: ${value}, expected ${expected}`);
  function follows({ from, to, middle: [x, y] }, message, shift = [0, 0]) {
    near(to.zoom / from.zoom, 2, message + " zoom");
    near(to.x, x + shift[0] - (x - from.x) * 2, message + " x");
    near(to.y, y + shift[1] - (y - from.y) * 2, message + " y");
  }
  const at = async (id, u = 0.5, v = 0.5) => {
    const r = await page.locator(`.shape[data-item="${id}"]`).boundingBox();
    return [r.x + r.width * u, r.y + r.height * v];
  };
  return { page, canvas, touch, cam, saved, pinch, follows, near, at, frames };
}
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

describe("touch and wheel navigation", { concurrency: 4 }, () => {
  for (const [name, key, mode] of [["Select", "v", "select"], ["Pan", "h", "hand"], ["Box", "r", "box"], ["Arrow", "l", "straight"],
    ["Pen", "p", "pen"], ["Text", "t", "text"], ["Section", "Shift+S", "section"]]) {
    test(`a pinch from empty canvas zooms around its middle with the ${name} tool and leaves nothing`, async t => {
      const { page, canvas, touch, saved, pinch, follows, cam } = await open(t);
      const before = await saved();
      await page.keyboard.press(key);
      assert.equal(await canvas.getAttribute("data-mode"), mode);
      if (name === "Select") await shot(page, "touch-before");
      const shift = [12, -20];
      follows(await pinch([90, 350], { shift }), name, shift);
      assert.equal(await page.locator(".marquee, .pen-anchor, .draft").count(), 0);
      if (name === "Select") await shot(page, "touch-pinch");
      // The finger that stays down does nothing until both have lifted.
      await touch("touchEnd", [110, 390]);
      const still = await cam();
      await touch("touchMove", [160, 450]);
      assert.deepEqual(await cam(), still);
      await touch("touchEnd");
      assert.equal(await canvas.getAttribute("data-mode"), mode, "the tool stays");
      assert.deepEqual(await saved(), before);
      assert.equal(await page.getByLabel("Edit label").count(), 0);
    });
  }

  test("a second finger cancels a move, and one finger still moves, pans and draws", async t => {
    const { page, touch, saved, pinch, follows, near, at, cam } = await open(t, { width: 360, height: 740 });
    const before = await saved();
    follows(await pinch(await at("a")), "from a shape");
    await touch("touchEnd");
    assert.deepEqual(await saved(), before, "the shape went back");
    assert.equal(await page.locator(".shape.selected, .shape.chosen, .port").count(), 0, "and nothing stays selected");

    const [x, y] = await at("a"), { zoom } = await cam();
    await touch("touchStart", [x, y]);
    await touch("touchMove", [x + 20, y + 30]);
    await touch("touchMove", [x + 40, y + 60]);
    await touch("touchEnd");
    const moved = (await saved()).nodes[0];
    assert.ok(moved.y > 40 / zoom && moved.x > 0, "one finger moves a shape");
    assert.equal((await cam()).zoom, zoom);
    assert.ok(await page.locator(".port").count(), "and selects it");

    await page.keyboard.press("h");
    const from = await cam();
    await touch("touchStart", [100, 500]);
    await touch("touchMove", [130, 460]);
    await touch("touchEnd");
    const panned = await cam();
    near(panned.x, from.x + 30, "one finger pans x");
    near(panned.y, from.y - 40, "one finger pans y");
    assert.equal(panned.zoom, from.zoom);

    await page.keyboard.press("r");
    await touch("touchStart", [100, 480]);
    await touch("touchMove", [220, 560]);
    await touch("touchEnd");
    await page.keyboard.press("Escape");
    assert.equal((await saved()).nodes.length, board.nodes.length + 1, "one finger draws a shape");
  });

  test("a third finger, a system cancel and a lost release do not make the board jump", async t => {
    const { touch, cam, pinch, near } = await open(t);
    await pinch([90, 350], { drag: 0 });
    const held = await cam();
    await touch("touchStart", [40, 350], [240, 350], [300, 600]);
    await touch("touchMove", [40, 350], [240, 350], [320, 650]);
    assert.deepEqual(await cam(), held, "the third finger has no effect");
    await touch("touchCancel");
    await touch("touchStart", [200, 230]);
    await touch("touchMove", [260, 300]);
    assert.deepEqual(await cam(), held, "the next finger starts a new gesture");
    await touch("touchEnd");
    const { from, to } = await pinch([90, 350], { drag: 0 });
    near(to.zoom, Math.min(4, from.zoom * 2), "a later pinch");
    await touch("touchEnd");
  });

  test("the pen keeps its earlier points through a pinch", async t => {
    const { page, touch, pinch } = await open(t);
    await page.keyboard.press("p");
    for (const p of [[100, 240], [220, 250]]) {
      await touch("touchStart", p);
      await touch("touchEnd");
    }
    assert.equal(await page.locator(".pen-anchor").count(), 2);
    const line = () => page.locator(".pen-line").getAttribute("d");
    // On the last point, where a tap finishes the path.
    await pinch([220, 250], { drag: 0 });
    await touch("touchEnd");
    assert.equal(await page.locator(".pen-anchor").count(), 2);
    assert.equal((await line()).match(/[LC]/g).length, 1);
    await page.keyboard.press("Enter");
    await page.locator(".shape.path").waitFor();
  });

  test("a pinch over a scrolling note moves the board and not its text", async t => {
    const { touch, pinch, follows, at, page } = await open(t);
    // A note scrolls once it is selected.
    await touch("touchStart", await at("memo", 0.3, 0.5));
    await touch("touchEnd");
    const scroller = page.locator("[data-note-scroll]");
    await scroller.waitFor();
    assert.ok(await scroller.evaluate(el => el.scrollHeight > el.clientHeight));
    follows(await pinch(await at("memo", 0.3, 0.5), { drag: 0 }), "over a note");
    await touch("touchEnd");
    assert.equal(await scroller.evaluate(el => el.scrollTop), 0);
  });

  test("a pin waits for the finger to lift, so a pinch never pins", async t => {
    const { page, touch, pinch, follows, at, saved } = await open(t);
    const pinnedTo = async () => (await saved()).nodes.find(node => node.id === "memo").pinnedTo;
    await page.locator('.shape[data-item="memo"]').click({ button: "right", position: { x: 12, y: 8 } });
    await page.getByRole("menuitem", { name: "Pin to…" }).click();
    await page.locator(".canvas[data-pinning]").waitFor();
    follows(await pinch(await at("a", 0.3), { drag: 0 }), "while pinning");
    await touch("touchEnd");
    assert.equal(await pinnedTo(), undefined);
    await touch("touchStart", await at("a", 0.8));
    await touch("touchEnd");
    assert.equal(await pinnedTo(), "a");
  });

  test("a fast swipe only pans, and a mouse wheel, Control and Command zoom", async t => {
    const { page, cam, near, frames } = await open(t, { width: 1100, height: 800 });
    const wheel = async (deltas, init = {}, gap = 16) => {
      const from = await cam();
      await page.locator(".canvas").evaluate(async (el, { deltas, init, gap }) => {
        for (const deltaY of deltas) {
          el.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX: 500, clientY: 300, bubbles: true, cancelable: true, ...init }));
          await new Promise(done => setTimeout(done, gap));
        }
        await new Promise(done => setTimeout(done, 260));
      }, { deltas, init, gap });
      await frames();
      return [from, await cam()];
    };
    const swipe = [12, 45, 88, 121, 96, 60, 30, 8], total = swipe.reduce((sum, y) => sum + y, 0);
    for (const deltaX of [3, 0]) {
      const [from, to] = await wheel(swipe, { deltaX });
      assert.equal(to.zoom, from.zoom);
      near(to.y, from.y - total, "the whole swipe pans");
      await wheel(swipe.map(y => -y), { deltaX: -deltaX });
    }
    for (const [deltas, init] of [[[120, 120]], [[12, 45], { ctrlKey: true }], [[12, 45], { metaKey: true }]]) {
      const [from, to] = await wheel(deltas, init);
      near(to.zoom / from.zoom, Math.exp(-deltas[0] * 0.003 - deltas[1] * 0.003), "zoom");
      assert.ok(to.zoom < from.zoom * 0.9);
      near(to.x + (500 - from.x) / from.zoom * to.zoom, 500, "the pointer stays over the same place");
    }
  });
});
