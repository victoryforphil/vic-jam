// Run from app after npm run build: node test/connector-inspector.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { fileAction } from "./file-action.mjs";

const shape = { type: "box", width: 150, height: 76, fill: "#ffffff" };
const flow = {
  formatVersion: 1, id: "synthetic-flow", title: "Request flow", revision: 1,
  nodes: [{ ...shape, id: "a", label: "Gateway", x: 0, y: 0 }, { ...shape, id: "b", label: "Worker", x: 430, y: 0 },
    { ...shape, id: "c", label: "Audit", x: 0, y: 230 }, { ...shape, id: "d", label: "Archive", x: 430, y: 230 }],
  edges: [{ id: "jobs", from: "a", to: "b", fromSide: "right", toSide: "left", route: "straight", label: "Send job" },
    { id: "back", from: "d", to: "c", fromSide: "left", toSide: "right", route: "straight", label: "" }],
};

async function openFlow(t, viewport = { width: 1202, height: 760 }) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(5000);
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator(".canvas").waitFor();
  const chooser = page.waitForEvent("filechooser");
  await fileAction(page, "Open JSON");
  await (await chooser).setFiles({ name: "flow.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(flow)) });
  const label = page.locator(".edge-label").first();
  await label.waitFor();
  const bar = page.getByRole("toolbar", { name: "Connector", exact: true });
  const control = name => bar.getByRole("button", { name });
  // Saving follows an edit by a tick.
  const edge = async (index = 0) => {
    await page.waitForTimeout(150);
    return page.evaluate(i => JSON.parse(localStorage.getItem("vic-jam:board:" + localStorage.getItem("vic-jam:last-board"))).edges[i], index);
  };
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.className);
  return { page, press: key => page.keyboard.press(key), label, bar, control, edge, focused };
}

const hits = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("one compact bar sits clear of the label and handles, and text controls replace it while editing", async t => {
  const { page, press, label, bar, control } = await openFlow(t);
  const text = page.getByRole("toolbar", { name: "Label formatting" });
  await label.click();
  await bar.waitFor();
  assert.equal(await text.count(), 0);
  assert.equal(await page.locator(".connector-inspector select").count(), 0);
  const box = await page.locator(".connector-inspector").boundingBox();
  assert.ok(box.width < 420 && box.height < 50, JSON.stringify(box));
  assert.ok(!hits(box, await label.boundingBox()));
  for (const handle of await page.locator("circle:is(.end, .bend-dot)").all()) assert.ok(!hits(box, await handle.boundingBox()));

  await control("Edit label").click();
  await text.waitFor();
  assert.equal(await bar.count(), 0);
  const editing = await page.locator(".inline-tools .formatting").boundingBox();
  assert.ok(Math.abs(editing.y - box.y) < 12 && !hits(editing, await label.boundingBox()), JSON.stringify({ box, editing }));
  await text.getByRole("button", { name: "Bold", exact: true }).click();
  await page.keyboard.type("Queue");
  await press("Enter");
  assert.equal(await label.textContent(), "Queue");
  await bar.waitFor();
  assert.equal(await text.count(), 0);
  await press("Control+z");
  assert.equal(await label.textContent(), "Send job");
});

test("color, stroke, weight and all four arrowhead pairs apply at once, one undo step each", async t => {
  const { page, press, label, control, edge } = await openFlow(t);
  await label.click();
  await control(/^Line color: Auto/).click();
  await page.getByRole("button", { name: "Line color #a82f36" }).click();
  assert.equal((await edge()).color, "#a82f36");
  await press("Escape");
  await control(/^Stroke: Solid, 2 px/).click();
  await page.locator(".connector-stroke label", { hasText: "Dashed" }).click();
  await page.locator(".connector-weights label", { hasText: /^6/ }).click();
  assert.deepEqual([(await edge()).lineStyle, (await edge()).lineWidth], ["dashed", 6]);
  // Undo works from inside the open panel.
  await press("Control+z");
  assert.deepEqual([(await edge()).lineStyle, (await edge()).lineWidth], ["dashed", undefined]);
  await press("Control+Shift+z");
  assert.equal((await edge()).lineWidth, 6);
  await press("Escape");
  await control(/^Arrowheads: End/).click();
  for (const [name, start, end] of [["Both ends", "arrow", undefined], ["Start", "arrow", "none"], ["None", undefined, "none"], ["End", undefined, undefined]]) {
    await page.locator(".connector-ends").getByRole("radio", { name, exact: true }).check({ force: true });
    const { startMarker, endMarker } = await edge();
    assert.deepEqual([startMarker, endMarker], [start, end], name);
  }
  await press("Control+z");
  assert.equal((await edge()).endMarker, "none", "a pair is one undo step");
  await press("Escape");
  await control(/^Line color: Red/).click();
  await page.getByRole("button", { name: "Custom color" }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  await hex.waitFor();
  await page.waitForTimeout(100);
  const picker = await page.locator(".connector-inspector :popover-open").boundingBox();
  assert.ok(!hits(picker, await page.locator(".chosen .line").boundingBox()), "the line stays visible while its color changes");
  await hex.fill("#123456");
  assert.equal(await page.locator(".chosen .line").evaluate(el => el.style.getPropertyValue("--line-color")), "#123456", "typing previews");
  assert.equal((await edge()).color, "#a82f36", "and commits only on Enter");
  await hex.press("Enter");
  assert.equal((await edge()).color, "#123456");
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  assert.equal((await edge()).color, undefined);
});

test("without room above, the bar becomes a row over the tool dock, and it leaves with the selection", async t => {
  const { page, press, label, bar } = await openFlow(t);
  await page.mouse.move(600, 600);
  const at = await label.boundingBox();
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(600, 600 - (at.y - 80), { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await label.click();
  const box = await page.locator(".connector-inspector").boundingBox();
  const dock = await page.locator(".compact-tools").boundingBox();
  assert.ok(dock.y - box.y - box.height > 0 && dock.y - box.y - box.height < 24, JSON.stringify({ box, dock }));
  assert.ok(Math.abs(box.x + box.width / 2 - 601) < 2);
  await press("Escape");
  assert.equal(await bar.count(), 0);
});

test("the bar follows a line after its bend is dragged", async t => {
  const { page, label } = await openFlow(t);
  await label.click();
  const handle = await page.locator(".bend-dot").boundingBox();
  const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 180, { steps: 5 });
  assert.equal(await page.locator(".connector-inspector").count(), 0, "it is out of the way during the drag");
  await page.mouse.up();
  const box = await page.locator(".connector-inspector").boundingBox(), text = await label.boundingBox();
  assert.ok(box.y + box.height <= text.y && text.y - box.y - box.height < 40, JSON.stringify({ box, text }));
});

test("routes change in place and yarn keeps only the controls it can use", async t => {
  const { page, press, label, control, edge, focused } = await openFlow(t);
  await label.click();
  const before = await control("Bent").boundingBox();
  await control("Bent").click();
  assert.equal((await edge()).route, "bent");
  assert.equal(await control("Bent").getAttribute("aria-pressed"), "true");
  assert.deepEqual(await control("Bent").boundingBox(), before, "the bar must not move from under the pointer");
  await control("Straight").click();
  await page.locator(".bend").focus();
  await press("Shift+ArrowDown");
  assert.ok((await edge()).bend);
  await control("Reset route").click();
  assert.equal((await edge()).bend, undefined);
  assert.equal(await focused(), "Drawing canvas");
  await control("Yarn").click();
  assert.equal((await edge()).route, "yarn");
  assert.equal(await control(/^(Stroke|Arrowheads):/).count(), 0);
  await control(/^Yarn color:/).click();
  await page.getByRole("button", { name: "Yarn color #3d6896" }).click();
  assert.equal((await edge()).color, "#3d6896");
  await press("Escape");
  await control("Delete").click();
  assert.equal((await edge()).id, "back");
  await press("Control+z");
  assert.deepEqual([(await edge()).route, (await edge()).color], ["yarn", "#3d6896"]);
});

test("the whole bar works from the keyboard and Escape backs out one level at a time", async t => {
  const { page, press, label, bar, edge, focused } = await openFlow(t);
  await label.click();
  await press("Alt+F10");
  assert.equal(await focused(), "Straight");
  for (let i = 0; i < 4; i++) await press("ArrowRight");
  assert.match(await focused(), /^Stroke:/);
  await press("Enter");
  await page.locator(".connector-stroke").waitFor();
  await page.waitForFunction(() => document.activeElement?.matches(".connector-stroke input:checked"));
  await press("ArrowRight");
  assert.equal((await edge()).lineStyle, "dashed");
  await press("Tab");
  await press("ArrowRight");
  assert.equal((await edge()).lineWidth, 3);
  await press("Escape");
  await page.locator(".connector-stroke").waitFor({ state: "hidden" });
  assert.match(await focused(), /^Stroke:/);
  await press("ArrowLeft");
  await press("Enter");
  await page.waitForFunction(() => document.activeElement?.textContent === "Auto");
  await press("ArrowRight");
  await press("Enter");
  assert.equal((await edge()).color, "#a82f36");
  await press("Escape");
  await press("Escape");
  assert.equal(await focused(), "Connector Send job, from Gateway to Worker");
  assert.equal(await bar.isVisible(), true, "leaving the bar keeps the selection");
});

test("a narrow view fits every control on one row, with panels and text controls on screen", async t => {
  const { page, press, label, bar, control } = await openFlow(t, { width: 390, height: 760 });
  const within = async target => {
    const box = await target.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 760, JSON.stringify(box));
    return box;
  };
  await label.click();
  assert.ok((await within(page.locator(".connector-inspector"))).height < 50);
  assert.equal(await bar.getByRole("button").count(), 8);
  for (const name of [/^Line color:/, /^Stroke:/, /^Arrowheads:/]) {
    await control(name).click();
    await within(page.locator(".connector-inspector :popover-open"));
    await press("Escape");
  }
  await control("Edit label").click();
  await within(page.locator(".inline-tools .formatting"));
  await page.getByRole("button", { name: "Font and size", exact: true }).click();
  await within(page.locator(".font-options"));
});
