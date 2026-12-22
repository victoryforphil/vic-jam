// Run after npm run build. Use a new browser profile and loopback preview for every run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { fileAction } from "./file-action.mjs";

async function openBoard(t) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  return page;
}

test("keyboard-only placement, editing, navigation and temporary pan", async (t) => {
  const page = await openBoard(t);
  const press = key => page.keyboard.press(key);
  const canvas = page.locator(".canvas");
  const mode = () => canvas.getAttribute("data-mode");
  const label = page.getByLabel("Edit label");
  await page.waitForSelector(".canvas:focus");
  for (const [key, tool] of [["x", "bent"], ["l", "straight"], ["v", "select"], ["r", "box"]]) {
    await press(key);
    assert.equal(await mode(), tool);
  }
  const before = await canvas.evaluate(el => el.style.backgroundPosition);
  await page.keyboard.down("Space");
  assert.equal(await mode(), "hand");
  await page.mouse.move(100, 150);
  await page.mouse.down();
  await page.mouse.move(147, 199);
  await page.mouse.up();
  await page.keyboard.up("Space");
  assert.notEqual(await canvas.evaluate(el => el.style.backgroundPosition), before);
  assert.equal(await mode(), "box");
  await press("Enter");
  await page.keyboard.type("V ? R");
  assert.equal(await label.textContent(), "V ? R");
  await press("Meta+Enter");
  await page.keyboard.type("Reply");
  await press("Enter");
  assert.equal(await page.locator(".hit").count(), 1);
  await press("Shift+Digit2");
  assert.equal(await page.getByTitle("Reset zoom").textContent(), "140%");
  await press("Meta+z");
  assert.equal(await page.getByText("Reply", { exact: true }).count(), 0);
  await press("Meta+Shift+z");
  assert.equal(await page.locator(".caption").last().textContent(), "Reply");
  await press("Tab");
  await press("Enter");
  assert.equal(await label.count(), 1);
  await press("Escape");
  assert.equal(await page.locator(".canvas:focus").count(), 1);
});

test("shortcut help restores its opener; controls and IME keep their own keys", async (t) => {
  const page = await openBoard(t);
  const press = key => page.keyboard.press(key);
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const canvas = page.locator(".canvas");
  const help = page.getByRole("button", { name: "Keyboard shortcuts" });
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await page.waitForSelector(".canvas:focus");
  await press("r");
  await press("Control+Shift+Slash");
  await dialog.waitFor();
  await press("Escape");
  assert.ok(await focused(canvas));
  assert.equal(await canvas.getAttribute("data-mode"), "box");
  await help.click();
  await page.getByLabel("Close shortcuts").click();
  assert.ok(await focused(help));
  await press("x");
  assert.equal(await canvas.getAttribute("data-mode"), "box");
  await press("Space");
  await dialog.waitFor();
  await press("?");
  assert.ok(await focused(help));
  await page.setViewportSize({ width: 390, height: 740 });
  await help.click();
  await press("PageDown");
  await page.waitForFunction(() => document.querySelector("#shortcuts")?.scrollTop > 0);
  await press("Escape");
  assert.ok(await focused(help));
  await page.setViewportSize({ width: 1440, height: 1000 });
  const menu = page.getByRole("button", { name: "File menu" });
  const share = page.getByRole("menuitem", { name: "Share", exact: true });
  const closeShare = page.getByRole("button", { name: "Close sharing" });
  await menu.click();
  await share.click();
  assert.ok(await focused(closeShare));
  await press("Escape");
  assert.ok(await focused(menu));
  await press("v");
  assert.equal(await canvas.getAttribute("data-mode"), "box");
  await press("Enter");
  await share.click();
  await closeShare.click();
  assert.ok(await focused(menu));

  const title = page.getByLabel("Board title");
  const originalTitle = await title.inputValue();
  await title.click();
  await page.keyboard.type("XL ? V");
  assert.equal(await dialog.count(), 0);
  for (const options of [
    { key: "Enter", isComposing: true }, { key: "Enter", keyCode: 229 },
    { key: "s", ctrlKey: true }, { key: "z", metaKey: true }, { key: "o", ctrlKey: true },
  ]) {
    const allowed = await title.evaluate((el, init) => el.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    ), options);
    assert.ok(allowed, `Title kept ${options.key}`);
  }
  assert.ok(await focused(title));
  await press("Escape");
  assert.equal(await title.inputValue(), originalTitle);
  assert.ok(await focused(canvas));
  await press("Shift+F10");
  await page.getByRole("menu", { name: "Canvas actions" }).waitFor();
  await press("Escape");
  assert.ok(await focused(canvas));
});

test("five consecutive labels at two zooms survive editing, undo and reload", async (t) => {
  const page = await openBoard(t);
  const caption = page.locator(".shape .caption");
  const editor = page.getByRole("textbox", { name: "Edit label" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const press = (key) => page.keyboard.press(key);
  const type = (text) => page.keyboard.type(text);
  const labels = [];

  for (const zoom of [100, 80]) {
    if (zoom === 80) await button("Zoom out").click();
    assert.equal(await page.getByTitle("Reset zoom").textContent(), zoom + "%");
    const y = zoom === 100 ? 285 : 660;
    await press("r");
    await page.mouse.click(260, y);
    for (const [index, name] of ["Request", "Validate", "Route", "Worker", "Store"].entries()) {
      if (index === 3) {
        await button("Box").click();
        await page.mouse.move(900, y - 55);
        await page.mouse.down();
        await page.mouse.move(1090, y + 55, { steps: 4 });
        await page.mouse.up();
      }
      if (index === 4) {
        await press("r");
        await page.mouse.click(1250, y);
      }
      // No wait, focus helper, fill or second click between placement and typing.
      await type(name);
      assert.equal(await editor.textContent(), name);
      labels.push(name);
      await press(index < 2 ? "Control+Enter" : "Enter");
    }
    assert.deepEqual(await caption.allTextContents(), labels);
    assert.equal(await page.evaluate(() => document.activeElement.matches(".canvas")), true);

    await press("Enter");
    assert.equal(await editor.evaluate(() => getSelection().toString()), "Store");
    await press("End");
    await press("Shift+Enter");
    await type("rhvodxl");
    await press("Enter");
    assert.equal(await caption.last().textContent(), "Store\nrhvodxl");
    await press("Control+z");
    assert.deepEqual(await caption.allTextContents(), labels);
    await press("Control+y");
    assert.equal(await caption.last().textContent(), "Store\nrhvodxl");
    await press("Control+z");

    await page.mouse.dblclick(1250, y);
    await type("cancel me");
    await press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.matches(".canvas")), true);
    assert.deepEqual(await caption.allTextContents(), labels);
    await press("Enter");
    // Emulate both ordinary composition and WebKit's 229 key at composition end.
    await editor.evaluate((el) => {
      const key = (options) => el.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", bubbles: true, cancelable: true, ...options,
      }));
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      key({ isComposing: true });
      key({ key: "Escape" });
      key({ ctrlKey: true });
      key({});
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      key({ keyCode: 229 });
    });
    assert.equal(await editor.textContent(), "Store");
    await press("Escape");
  }

  await press("r");
  await page.mouse.click(345, 795);
  await press("Escape");
  await page.mouse.click(480, 795);
  await page.mouse.click(345, 795);
  await press("Enter");
  await type("Review draft");
  await page.getByRole("textbox", { name: "Board title" }).click();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Board title");
  labels.push("Review draft");
  await page.waitForFunction((expected) => {
    const id = localStorage.getItem("vic-jam:last-board");
    const board = JSON.parse(localStorage.getItem("vic-jam:board:" + id));
    return board?.nodes.at(-1)?.label === expected;
  }, labels.at(-1));
  await page.reload();
  await caption.first().waitFor();
  assert.deepEqual(await caption.allTextContents(), labels);
  assert.equal(await page.locator(".hit").count(), 4);

  await page.setViewportSize({ width: 390, height: 740 });
  await button("Fit board").click();
  await page.locator(".shape").last().click();
  await press("Control+Enter");
  assert.equal(await editor.textContent(), "");
  await type("Next box");
  await press("Enter");
  assert.equal(await caption.last().textContent(), "Next box");
  assert.equal(await page.locator(".hit").count(), 5);
});

test("mixed shape and arrow styles survive editing, Save/Open and reload", async t => {
  const page = await openBoard(t);
  await page.setViewportSize({ width: 1100, height: 660 });
  const button = name => page.getByRole("button", { name, exact: true });
  const press = key => page.keyboard.press(key);
  const input = page.getByRole("textbox", { name: "Edit label" });
  const capture = async name => {
    if (!process.env.LABEL_EVIDENCE) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${process.env.LABEL_EVIDENCE}/${name}.png` });
  };
  const open = async file => {
    const chooser = page.waitForEvent("filechooser");
    await fileAction(page, "Open JSON");
    await (await chooser).setFiles(file);
  };
  const shape = { type: "box", x: 0, y: 0, width: 240, height: 132, fill: "#ffffff" };
  const board = {
    formatVersion: 1, id: "request-flow", title: "Request flow", revision: 1,
    nodes: [
      { ...shape, id: "api", label: "Gateway\nValidate request" },
      { ...shape, x: 540, id: "worker", label: "Worker\nProcess job", fill: "#d8f6ef" },
    ],
    edges: [{ id: "jobs", from: "api", to: "worker", fromSide: "right", toSide: "left", route: "straight", label: "POST /jobs" }],
  };
  await open({ name: "flow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(board)) });
  const gateway = page.locator(".caption").first();
  const edge = page.locator(".edge-label");
  await edge.waitFor();
  await capture("labels-before");
  await page.locator(".shape").first().dblclick();
  await press("Control+Home");
  await press("Shift+End");
  await press("Control+b");
  await button("Italic").click();
  await button("Font and size").click();
  await button("Bookish").click();
  await button("Font and size").click();
  await page.getByRole("button", { name: /Medium/ }).click();
  await press("Control+a");
  assert.equal(await button("Bold").getAttribute("aria-pressed"), "mixed");
  assert.match(await button("Font and size").textContent(), /Mixed/);
  await button("Bold").click();
  assert.equal(await button("Bold").getAttribute("aria-pressed"), "true");
  await press("Control+z");
  assert.equal(await button("Bold").getAttribute("aria-pressed"), "mixed");
  await press("Control+End");
  await press("Control+Shift+ArrowLeft");
  await press("Control+u");
  await press("Control+k");
  const address = page.getByRole("textbox", { name: "Link address" });
  await address.fill("javascript:alert(1)");
  await press("Enter");
  await page.getByRole("alert").waitFor();
  await address.fill("https://example.org/request");
  await button("Apply link").click();
  await press("Enter");
  assert.equal(await gateway.locator("a").getAttribute("href"), "https://example.org/request");
  assert.equal(await gateway.locator('[data-typeface="Bookish"]').textContent(), "Gateway");
  assert.equal(await gateway.locator('[data-format~="Italic"]').evaluate(el => el.style.fontSize), "24px");
  await edge.dblclick();
  await press("Control+Home");
  for (let i = 0; i < 4; i++) await press("Shift+ArrowRight");
  await button("Code").click();
  await press("Control+End");
  await press("Shift+Enter");
  await press("Control+i");
  await page.keyboard.type("queued");
  await press("Enter");
  assert.equal(await edge.textContent(), "POST /jobs\nqueued");
  assert.equal(await edge.locator("[data-code]").textContent(), "POST");
  assert.equal(await edge.locator('[data-format~="Italic"]').textContent(), "queued");
  await press("Control+z");
  assert.equal(await edge.textContent(), "POST /jobs");
  await press("Control+y");
  await press("Escape");
  await capture("labels-after");
  await edge.dblclick();
  await press("Control+a");
  assert.equal(await button("Code").getAttribute("aria-pressed"), "mixed");
  await capture("labels-mixed");
  await press("Alt+F10");
  await press("ArrowRight");
  assert.equal(await button("Bold").evaluate(el => el === document.activeElement), true);
  await press("Escape");
  await press("Control+e");
  assert.equal(await button("Code").getAttribute("aria-pressed"), "true");
  await press("Escape");
  assert.equal(await edge.locator("[data-code]").textContent(), "POST");
  const download = page.waitForEvent("download");
  await fileAction(page, "Save JSON");
  const path = await (await download).path();
  await page.reload();
  await edge.waitFor();
  assert.equal(await edge.locator("[data-code]").textContent(), "POST");
  page.once("dialog", dialog => dialog.accept());
  await open(path);
  await page.waitForFunction(id => {
    const current = localStorage.getItem("vic-jam:last-board");
    return current && current !== id;
  }, board.id);
  assert.equal(await gateway.textContent(), board.nodes[0].label);
  assert.equal(await edge.textContent(), "POST /jobs\nqueued");
  assert.equal(await gateway.locator("a").textContent(), "request");
  await page.setViewportSize({ width: 390, height: 740 });
  await button("Fit board").click();
  await edge.dblclick();
  await input.waitFor();
  const bounds = await button("Link").boundingBox();
  assert.ok(bounds.x + bounds.width <= 390);
  await capture("labels-narrow");
  await button("Link").click();
  await address.fill("https://example.org/jobs");
  await press("Enter");
  await press("Enter");
  assert.equal((await edge.locator("a").allTextContents()).join(""), "POST /jobs\nqueued");
  await press("Enter");
  await press("Control+Home");
  await press("ArrowRight");
  await press("Control+k");
  assert.equal(await address.inputValue(), "https://example.org/jobs");
  await button("Remove link").click();
  await press("Enter");
  assert.equal(await edge.locator("a").count(), 0);
  assert.equal(await edge.locator("[data-code]").textContent(), "POST");
});
