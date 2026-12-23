// Run after npm run build, or point JAM_URL at a dev server. Every run uses a fresh browser profile.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

async function openBoard(t, viewport = { width: 1280, height: 900 }, colorScheme = "light") {
  let url = process.env.JAM_URL;
  if (!url) {
    const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
    t.after(() => server.close());
    url = server.resolvedUrls.local[0];
  }
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? { executablePath: process.env.CHROME_BIN }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport, colorScheme });
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.locator(".canvas").waitFor();
  const press = key => page.keyboard.press(key);
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))));
  // Saving follows the edit by a tick, so let it land before reading the stored board.
  const readBoard = async () => { await page.waitForTimeout(150); return stored(); };
  const nodes = async () => (await readBoard()).nodes;
  async function place(x, y) {
    await press("r");
    await page.mouse.click(x, y);
    // A new shape opens its label for typing. Leave it selected and focus the canvas.
    await page.getByLabel("Edit label").waitFor();
    await press("Escape");
    await page.locator(".canvas:focus").waitFor();
    await page.getByRole("button", { name: "Appearance", exact: true }).waitFor();
  }
  const appearance = page.getByRole("button", { name: "Appearance", exact: true });
  const panel = page.getByRole("dialog", { name: "Appearance" });
  const open = async () => { await appearance.click(); await panel.waitFor(); };
  return { page, press, readBoard, nodes, place, appearance, panel, open };
}

const near = (a, b, slack = 2) => Math.abs(a - b) <= slack;

test("Appearance applies swatches and styles from the gesture itself, with no Apply or Cancel", async t => {
  const { page, press, nodes, place, open, panel } = await openBoard(t);
  await place(500, 450);
  await open();
  assert.equal(await panel.getByRole("button", { name: /^(Apply|Cancel)$/ }).count(), 0);
  await panel.getByRole("button", { name: "Fill: Yellow" }).click();
  assert.equal((await nodes())[0].appearance?.backgroundColor, "#ffefac");
  await panel.getByRole("radio", { name: "Dashed" }).check({ force: true });
  await panel.getByRole("button", { name: "Stroke: Red" }).click();
  await panel.getByRole("radio", { name: "8" }).check({ force: true });
  const [after] = await nodes();
  assert.deepEqual(after.appearance, { backgroundColor: "#ffefac", frame: "dashed", frameColor: "#bd4c52", frameWidth: 8 });
  // Each choice is its own undo step: the last one goes first, and it works while the popover is open.
  await press("Control+z");
  assert.equal((await nodes())[0].appearance.frameWidth, undefined);
  assert.equal((await nodes())[0].appearance.frameColor, "#bd4c52");
  await press("Control+z");
  assert.equal((await nodes())[0].appearance.frameColor, undefined);
  await press("Control+Shift+z");
  assert.equal((await nodes())[0].appearance.frameColor, "#bd4c52");
  assert.equal(await panel.isVisible(), true);
  assert.equal(await panel.getByRole("button", { name: "Stroke: Red", exact: true }).getAttribute("aria-pressed"), "true");
});

test("a slider drag previews live, commits one history entry on release and Escape restores", async t => {
  const { page, press, nodes, place, open, panel } = await openBoard(t);
  await place(500, 450);
  await open();
  const slider = panel.getByRole("slider", { name: "Layer" });
  const box = await slider.boundingBox();
  const at = fraction => [box.x + box.width * fraction, box.y + box.height / 2];
  const shape = page.locator(".shape.selected").first();
  const faded = () => shape.evaluate(el => getComputedStyle(el).opacity + "|" + el.querySelector("svg")?.parentElement?.style.opacity);
  await page.mouse.move(...at(0.98));
  await page.mouse.down();
  await page.mouse.move(...at(0.5), { steps: 6 });
  assert.equal((await nodes())[0].appearance, undefined, "a drag is not committed yet");
  const live = Number((await panel.locator("section[aria-label=Layer] .iu-range-value").textContent()).replace(/\D/g, ""));
  assert.ok(live > 40 && live < 65, `live value ${live}`);
  await page.mouse.up();
  const committed = (await nodes())[0].appearance.opacity;
  assert.ok(near(committed, live, 3));
  // One drag is one undo step.
  await press("Control+z");
  assert.equal((await nodes())[0].appearance?.opacity, undefined);
  await press("Control+Shift+z");
  // Escape during a second drag restores the committed value and writes nothing.
  await page.mouse.move(...at(committed / 100));
  await page.mouse.down();
  await page.mouse.move(...at(0.1), { steps: 5 });
  await press("Escape");
  await page.mouse.move(...at(0.9), { steps: 4 });
  await page.mouse.up();
  assert.equal((await nodes())[0].appearance.opacity, committed);
  assert.equal(await panel.isVisible(), true, "Escape cancelled the drag instead of closing the popover");
  assert.match(await panel.locator("section[aria-label=Layer] .iu-range-value").last().textContent(), new RegExp(`${committed}\\s*%`));
  await press("Control+z");
  assert.equal((await nodes())[0].appearance?.opacity, undefined, "Escape added no history entry");
  // With nothing active, Escape closes and keeps committed changes.
  await panel.getByRole("button", { name: "Fill: Mint" }).click();
  await press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal((await nodes())[0].appearance.backgroundColor, "#bdeedd");
  await page.waitForFunction(() => document.activeElement?.classList.contains("canvas"));
});

test("custom colors take 3 or 6 hex digits, reject invalid text and commit once", async t => {
  const { page, press, nodes, place, open, panel } = await openBoard(t);
  await place(500, 450);
  await open();
  await panel.getByRole("button", { name: "Custom fill" }).click();
  const hex = panel.getByRole("textbox", { name: "Hex color" });
  await hex.fill("#1a2");
  assert.equal((await nodes())[0].appearance, undefined, "typing previews only");
  assert.equal(await page.locator(".shape.selected").first().evaluate(el =>
    [...el.querySelectorAll("svg, svg *")].some(node => node.getAttribute("fill") === "#11aa22")), true, "live preview on the shape");
  await press("Enter");
  assert.equal((await nodes())[0].appearance.backgroundColor, "#11aa22");
  await hex.fill("#12");
  assert.ok(await panel.getByText(/3 or 6 hex digits/).isVisible());
  await press("Enter");
  assert.equal((await nodes())[0].appearance.backgroundColor, "#11aa22", "invalid text writes nothing");
  assert.equal(await hex.inputValue(), "#11aa22");
  await hex.fill("#12");
  await press("Escape");
  assert.equal(await hex.inputValue(), "#11aa22");
  assert.equal(await panel.isVisible(), true);
  await hex.fill("#445566");
  await panel.getByRole("button", { name: "Fill: White" }).focus();
  assert.equal((await nodes())[0].appearance.backgroundColor, "#445566", "blur commits a valid entry");
  // Only committed colors become recent.
  const recent = panel.getByRole("group", { name: "Recent fill colors" });
  assert.deepEqual(await recent.getByRole("button").evaluateAll(els => els.map(el => el.title)), ["Recent: #445566", "Recent: #11AA22"]);
  await press("Control+z");
  await press("Control+z");
  assert.equal((await nodes())[0].appearance, undefined);
});

test("plane drag commits once on release and Escape discards it", async t => {
  const { page, press, nodes, place, open, panel } = await openBoard(t);
  await place(500, 450);
  await open();
  await panel.getByRole("button", { name: "Custom fill" }).click();
  const plane = await panel.locator(".inline-color-plane").boundingBox();
  await page.mouse.move(plane.x + 40, plane.y + 30);
  await page.mouse.down();
  await page.mouse.move(plane.x + 120, plane.y + 60, { steps: 5 });
  await press("Escape");
  await page.mouse.move(plane.x + 160, plane.y + 20, { steps: 3 });
  await page.mouse.up();
  assert.equal((await nodes())[0].appearance, undefined);
  await page.mouse.move(plane.x + 40, plane.y + 30);
  await page.mouse.down();
  await page.mouse.move(plane.x + 130, plane.y + 70, { steps: 8 });
  assert.equal((await nodes())[0].appearance, undefined);
  await page.mouse.up();
  const color = (await nodes())[0].appearance.backgroundColor;
  assert.match(color, /^#[0-9a-f]{6}$/);
  await press("Control+z");
  assert.equal((await nodes())[0].appearance, undefined, "one drag, one undo");
});

test("a mixed selection shows Mixed and changes only the property that was touched", async t => {
  const { page, press, nodes, place, open, panel } = await openBoard(t);
  await place(400, 400);
  await open();
  await panel.getByRole("button", { name: "Fill: Peach" }).click();
  await press("Escape");
  await page.locator(".canvas:focus").waitFor();
  await press("Escape");
  await place(700, 500);
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await panel.getByRole("button", { name: "Fill: Blue" }).click();
  await panel.getByRole("radio", { name: "Dotted" }).check({ force: true });
  await press("Escape");
  await page.locator(".canvas:focus").waitFor();
  await press("Control+a");
  await open();
  assert.ok(await panel.getByText(/Mixed · 2 colors/).isVisible());
  assert.equal(await panel.getByRole("radio", { name: "Dotted" }).isChecked(), false, "mixed stroke styles select nothing");
  await panel.getByRole("button", { name: "Stroke: Green" }).click();
  const [one, two] = await nodes();
  assert.equal(one.appearance.backgroundColor, "#ffd9c2");
  assert.equal(two.appearance.backgroundColor, "#c9e5ff");
  assert.equal(one.appearance.frameColor, "#227355");
  assert.equal(two.appearance.frameColor, "#227355");
  assert.equal(one.appearance.frame, undefined, "a visible default outline is left as it was");
  assert.equal(two.appearance.frame, "dotted", "unrelated properties are never overwritten");
  await press("Control+z");
  const [a, b] = await nodes();
  assert.equal(a.appearance.frameColor, undefined);
  assert.equal(b.appearance.frameColor, undefined);
});

test("font menu commits a custom size on Enter or blur without an Apply button and rejects bad values", async t => {
  const { page, press, nodes, place } = await openBoard(t);
  await place(500, 450);
  await press("Enter");
  const editor = page.getByRole("textbox", { name: "Edit label" });
  const textSize = () => editor.evaluate(el => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
    return getComputedStyle(text.parentElement).fontSize;
  });
  await page.keyboard.type("Sized");
  await press("Control+a");
  const font = page.getByRole("button", { name: "Font and size" });
  await font.click();
  const dialog = page.getByRole("dialog", { name: "Font and size" });
  assert.equal(await dialog.getByRole("button", { name: "Apply" }).count(), 0);
  const size = dialog.getByRole("spinbutton", { name: "Custom size" });
  await size.fill("300");
  await press("Enter");
  assert.equal(await size.inputValue(), "16", "out of range is put back");
  await size.fill("30");
  assert.equal(await textSize(), "30px", "valid input previews the selected text");
  await press("Escape");
  assert.equal(await textSize(), "16px", "cancelling restores the original text size");
  assert.equal(await size.inputValue(), "16", "Escape reverts typed text first");
  assert.equal(await dialog.isVisible(), true);
  await size.fill("30");
  await press("Enter");
  await dialog.waitFor({ state: "hidden" });
  assert.match(await font.textContent(), /30/);
  await font.click();
  await dialog.getByRole("spinbutton", { name: "Custom size" }).fill("44");
  await page.mouse.click(900, 700);
  await dialog.waitFor({ state: "hidden" });
  assert.match(JSON.stringify(await nodes()), /"fontSize":44/, "leaving the field commits it");
});

test("the quick custom color applies without a button and Undo works after closing it", async t => {
  const { page, press, nodes, place } = await openBoard(t);
  await place(500, 450);
  await page.locator(".colors").getByRole("button", { name: "Custom fill" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Custom fill" });
  assert.equal(await dialog.getByRole("button", { name: /^(Apply|Cancel)$/ }).count(), 0);
  const before = (await nodes())[0].fill;
  await dialog.getByRole("textbox", { name: "Hex color" }).fill("#a1b2c3");
  assert.equal((await nodes())[0].fill, before, "typing previews only");
  await press("Enter");
  assert.equal((await nodes())[0].fill, "#a1b2c3");
  await press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.locator(".canvas:focus").waitFor();
  await press("Control+z");
  assert.equal((await nodes())[0].fill, before);
});

test("free connector markers and stroke keep their style while custom color previews and commits", async t => {
  const { page, press, readBoard } = await openBoard(t);
  await page.locator(".canvas:focus").waitFor();
  await press("l");
  await page.mouse.move(400, 420);
  await page.mouse.down();
  await page.mouse.move(760, 420, { steps: 5 });
  await page.mouse.up();
  await press("v");
  await page.mouse.click(580, 420);
  const line = page.locator(".wires .line:not(.preview)");
  const bar = page.getByRole("toolbar", { name: "Connector", exact: true });
  const choose = async (panel, choice) => {
    await bar.getByRole("button", { name: panel }).click();
    await page.getByRole("radio", { name: choice, exact: true }).check({ force: true });
    await press("Escape");
  };
  const saved = async () => (await readBoard()).edges[0];
  const heads = async () => [!!await line.getAttribute("marker-start"), !!await line.getAttribute("marker-end")];
  assert.deepEqual(await heads(), [false, true]);
  await choose(/^Arrowheads:/, "None");
  assert.deepEqual(await heads(), [false, false]);
  await choose(/^Arrowheads:/, "Start");
  assert.deepEqual(await heads(), [true, false]);
  await choose(/^Arrowheads:/, "Both ends");
  assert.deepEqual(await heads(), [true, true]);
  await choose(/^Stroke:/, "Dotted");
  await choose(/^Stroke:/, "4 px");
  assert.equal(await line.evaluate(el => el.style.strokeDasharray), "0, 9");
  await bar.getByRole("button", { name: /^Line color:/ }).click();
  const picker = page.getByRole("dialog", { name: /^Line color:/ });
  await picker.getByRole("button", { name: "Custom color" }).click();
  const hex = picker.getByRole("textbox", { name: "Hex color" });
  await hex.fill("#a04");
  assert.equal(await line.evaluate(el => el.style.getPropertyValue("--line-color")), "#aa0044");
  assert.equal((await saved()).color, undefined);
  assert.ok(await hex.evaluate(el => el === document.activeElement), "opening the picker does not blur the field");
  await press("Escape");
  assert.equal(await line.evaluate(el => el.style.getPropertyValue("--line-color")), "");
  await hex.fill("#a04");
  await press("Enter");
  assert.equal((await saved()).color, "#aa0044");
  await press("Escape");
  await picker.waitFor({ state: "hidden" });
  await page.locator(".canvas:focus").waitFor();
  await press("Control+z");
  const edge = await saved();
  assert.equal(edge.color, undefined);
  assert.deepEqual([edge.lineStyle, edge.lineWidth, edge.startMarker, edge.endMarker], ["dotted", 4, "arrow", undefined]);
  assert.deepEqual(await heads(), [true, true]);
  await page.getByRole("button", { name: "Bent", exact: true }).click();
  const bent = await saved();
  assert.deepEqual([bent.route, bent.lineStyle, bent.lineWidth, bent.startMarker], ["bent", "dotted", 4, "arrow"]);
});

test("rich text shading applies without confirmation and leaves the heading intact on reload", async t => {
  const { page, press, nodes, open, panel } = await openBoard(t, { width: 900, height: 740 }, "dark");
  await page.locator(".canvas:focus").waitFor();
  await press("t");
  await press("Enter");
  await page.getByRole("textbox", { name: "Edit canvas text" }).waitFor();
  await page.keyboard.type("## Review");
  await press("Control+Enter");
  const heading = page.locator(".text-line[data-block=heading]").getByText("Review");
  await heading.waitFor();
  await page.getByRole("button", { name: "Shade", exact: true }).click();
  const [shaded] = await nodes();
  assert.deepEqual(shaded.appearance, { background: "solid", backgroundColor: "#8a96a8", backgroundAlpha: 18 });
  await open();
  await panel.getByRole("button", { name: "Fill: Mint" }).click();
  assert.deepEqual((await nodes())[0].appearance, { ...shaded.appearance, backgroundColor: "#bdeedd" });
  await press("Control+z");
  assert.deepEqual((await nodes())[0].appearance, shaded.appearance);
  await press("Control+Shift+z");
  assert.deepEqual((await nodes())[0].appearance, { ...shaded.appearance, backgroundColor: "#bdeedd" });
  await press("Escape");
  await panel.waitFor({ state: "hidden" });
  await page.reload();
  await heading.waitFor();
  const [reopened] = await nodes();
  assert.deepEqual(reopened.blocks, [{ line: 0, type: "heading", level: 2 }]);
  assert.deepEqual(reopened.appearance, { ...shaded.appearance, backgroundColor: "#bdeedd" });
});

test("keyboard-only compact dock and Appearance commit colors, and Escape restores canvas focus", async t => {
  const { page, press, nodes, appearance, panel } = await openBoard(t, { width: 390, height: 740 }, "dark");
  async function tabTo(target) {
    for (let i = 0; i < 60; i++) {
      if (await target.evaluate(el => el === document.activeElement)) return;
      await press("Tab");
    }
    assert.fail("Target was not reachable by Tab");
  }
  const canvas = page.locator(".canvas");
  const tools = page.getByRole("toolbar", { name: "Drawing tools" });
  await tabTo(tools.getByRole("button", { name: "Select", exact: true }));
  await press("ArrowRight");
  await press("ArrowRight");
  await press("Enter");
  const box = tools.getByRole("dialog", { name: "Box", exact: true });
  await box.waitFor();
  await tabTo(box.getByRole("button", { name: "Custom fill", exact: true }));
  await press("Space");
  const custom = box.getByRole("dialog", { name: "Custom fill" });
  await custom.waitFor();
  await tabTo(custom.getByRole("textbox", { name: "Hex color" }));
  await press("Control+a");
  await page.keyboard.type("#a04");
  await press("Enter");
  await press("Escape");
  await custom.waitFor({ state: "hidden" });
  await press("Escape");
  await box.waitFor({ state: "hidden" });
  await tabTo(canvas);
  await press("Enter");
  await page.getByRole("textbox", { name: "Edit label" }).waitFor();
  await press("Escape");
  assert.equal((await nodes())[0].fill, "#aa0044");
  await tabTo(appearance);
  await press("Enter");
  await panel.waitFor();
  await tabTo(panel.getByRole("button", { name: "Fill: Yellow" }));
  await press("Space");
  assert.equal((await nodes())[0].appearance.backgroundColor, "#ffefac");
  await press("Control+z");
  assert.equal((await nodes())[0].appearance, undefined);
  await press("Escape");
  await panel.waitFor({ state: "hidden" });
  await page.locator(".canvas:focus").waitFor();
});
