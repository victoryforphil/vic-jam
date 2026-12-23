// Run from app after npm run build: node test/selection-geometry.mjs
// Free line ends move, delete and scale with the selection, and a shrunk selection keeps its corner. Synthetic boards.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

const shots = process.env.GEOMETRY_SHOTS;
const box = (id, x, y, more) => ({ id, type: "box", x, y, width: 160, height: 90, label: id, fill: "#dcecff", ...more });
const start = (id, nodes, edges = []) => ({ formatVersion: 1, id, title: "Geometry", revision: 0, nodes, edges });
const line = (id, from, to, more) => ({ id, from, to, route: "straight", label: "", ...more });

let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => { await browser?.close(); await server?.close(); });

async function open(t, data) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  t.after(() => context.close());
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(String(error)));
  t.after(() => assert.deepEqual(errors, []));
  await page.route("https://**", route => route.abort());
  await page.addInitScript(data => {
    localStorage.setItem("vic-jam:board:" + data.id, JSON.stringify(data));
    localStorage.setItem("vic-jam:last-board", data.id);
  }, data);
  await page.goto(server.resolvedUrls.local[0]);
  const first = page.locator(`.shape[data-item="${data.nodes[0].id}"]`);
  await first.waitFor();
  const saved = async () => {
    await page.waitForTimeout(150);
    const board = await page.evaluate(id => JSON.parse(localStorage.getItem("vic-jam:board:" + id)), data.id);
    return { ...board, line: Object.fromEntries(board.edges.map(edge => [edge.id, [edge.from, edge.to]])),
      at: Object.fromEntries(board.nodes.map(node => [node.id, [node.x, node.y]])) };
  };
  // The view can move a new board, so read where board points are on the screen.
  const origin = await first.boundingBox(), { x, y, width } = data.nodes[0], zoom = origin.width / width;
  const screen = (px, py) => [origin.x + (px - x) * zoom, origin.y + (py - y) * zoom];
  const drag = async (from, by, { drop = true } = {}) => {
    const [sx, sy] = from;
    await page.mouse.move(sx, sy);
    // Meta moves freely, without the grid.
    await page.mouse.down();
    await page.keyboard.down("Meta");
    await page.mouse.move(sx + by[0] * zoom / 2, sy + by[1] * zoom / 2);
    await page.mouse.move(sx + by[0] * zoom, sy + by[1] * zoom);
    if (drop) { await page.mouse.up(); await page.keyboard.up("Meta"); }
  };
  const undone = async () => {
    await page.keyboard.press("ControlOrMeta+z");
    const { nodes, edges } = await saved();
    assert.deepEqual([nodes, edges], [data.nodes, data.edges], "one undo restores the board");
  };
  return { page, saved, screen, drag, undone, zoom, shot: name => shots && page.screenshot({ path: `${shots}/${name}.png` }) };
}
const near = (actual, expected) => actual.flat().forEach((value, i) => assert.ok(Math.abs(value - expected.flat()[i]) < 0.6, `${actual} is not ${expected}`));
const points = ends => ends.map(end => [end.x, end.y]);

test("free line ends move, delete and scale with what they are in", async t => {
  const board = start("synthetic-lines", [
    { id: "area", type: "section", x: 0, y: 0, width: 420, height: 320, label: "Area" }, box("inner", 40, 60, { parentId: "area" }), box("peer", 560, 60),
  ], [line("free", { x: 60, y: 220 }, { x: 300, y: 260 }), line("half", "inner", { x: 340, y: 105 }, { fromSide: "right" })]);
  const { page, saved, screen, drag, undone, shot } = await open(t, board);
  const middle = screen(180, 240);

  await drag(middle, [50, 30]);
  near(points((await saved()).line.free), [[110, 250], [350, 290]]);
  await undone();

  await page.mouse.click(...middle);
  await page.keyboard.press("Shift+ArrowDown");
  assert.deepEqual((await saved()).line.free, [{ x: 60, y: 230 }, { x: 300, y: 270 }]);
  await undone();

  await page.mouse.click(...screen(270, 105));
  await page.keyboard.press("ArrowRight");
  assert.deepEqual((await saved()).line.half, ["inner", { x: 341, y: 105 }]);
  await undone();

  // The section alone, by its title.
  await drag(screen(30, 14), [100, 40]);
  let now = await saved();
  near([now.at.area, now.at.inner, now.at.peer], [[100, 40], [140, 100], [560, 60]]);
  near(points(now.line.free), [[160, 260], [400, 300]]);
  near(points([now.line.half[1]]), [[440, 145]]);
  await undone();

  await page.locator(".canvas").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await shot("before-move");
  await drag(screen(600, 100), [100, 0], { drop: false });
  await shot("moving");
  await page.mouse.up();
  await page.keyboard.up("Meta");
  now = await saved();
  near([now.at.area, now.at.inner, now.at.peer], [[100, 0], [140, 60], [660, 60]]);
  near(points(now.line.free), [[160, 220], [400, 260]]);
  await undone();

  await page.keyboard.press("Escape");
  await page.mouse.click(...screen(30, 14), { button: "right" });
  const remove = page.getByRole("menuitem", { name: /Delete Section \+ Content/ });
  assert.match(await remove.textContent(), /3 items/);
  await remove.click();
  now = await saved();
  assert.deepEqual([now.nodes.map(node => node.id), now.edges], [["peer"], []]);
  await undone();
});

test("a shrunk selection stops at the first minimum and keeps the opposite corner", async t => {
  const spots = [[0, 0], [200, 0], [400, 0], [600, 300]];
  const board = start("synthetic-shrink", spots.map(([x, y], i) => box("b" + i, x, y)), [line("free", { x: 200, y: 200 }, { x: 500, y: 300 })]);
  const { page, saved, drag, undone, shot } = await open(t, board);
  for (const corner of ["nw", "ne", "se", "sw"]) {
    await page.locator(".canvas").focus();
    await page.keyboard.press("ControlOrMeta+a");
    const at = await page.locator(`.resize-handle.${corner}`).boundingBox();
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    await drag([at.x + at.width / 2, at.y + at.height / 2], [(west ? 1 : -1) * 562, (north ? 1 : -1) * 289]);
    if (corner === "nw") await shot("shrunk");
    const { nodes, line } = await saved();
    for (const node of nodes) near([node.width, node.height], [64, 44]);
    near([west ? Math.max(...nodes.map(node => node.x + node.width)) : Math.min(...nodes.map(node => node.x)),
      north ? Math.max(...nodes.map(node => node.y + node.height)) : Math.min(...nodes.map(node => node.y))], [west ? 760 : 0, north ? 390 : 0]);
    near([nodes[1].x - nodes[0].x, nodes[2].x - nodes[1].x], [80, 80]);
    const [from, to] = line.free;
    near([to.x - from.x, to.y - from.y], [300 * 0.4, 100 * 44 / 90]);
    await undone();
  }
});

test("pressing one member moves or deletes the whole group with the lines inside it", async t => {
  const board = start("synthetic-group", [box("a", 0, 0, { groupId: "g" }), box("b", 400, 200, { groupId: "g" })],
    [line("free", { x: 220, y: 60 }, { x: 340, y: 160 }), line("outside", { x: 0, y: 340 }, { x: 200, y: 340 })]);
  const { page, saved, screen, drag, undone } = await open(t, board);
  await drag(screen(20, 20), [60, 40]);
  const now = await saved();
  near([now.at.a, now.at.b], [[60, 40], [460, 240]]);
  near(points(now.line.free), [[280, 100], [400, 200]]);
  assert.deepEqual(now.line.outside, [board.edges[1].from, board.edges[1].to]);
  await undone();
  await page.mouse.click(...screen(20, 20));
  await page.keyboard.press("Delete");
  const left = await saved();
  assert.deepEqual([left.nodes, left.edges.map(edge => edge.id)], [[], ["outside"]]);
  await undone();
});
