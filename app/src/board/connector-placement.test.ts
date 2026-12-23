import assert from "node:assert/strict";
import test from "node:test";
import { placeBeside, type Box, type ConnectorSpot } from "./connector-placement.ts";

const size = { width: 340, height: 42 };
const wide: Box = { left: 8, top: 70, right: 1194, bottom: 740 };
const spot = (a: [number, number], b: [number, number], extra: Partial<ConnectorSpot> = {}): ConnectorSpot => {
  const [from, to] = [a, b].map(([x, y]) => ({ x, y }));
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return { key: "view", middle, line: [from, to], handles: [from, to, middle], shapes: [], ...extra };
};
const boxOf = ({ center, top }: { center: number; top: number }, { width, height } = size): Box =>
  ({ left: center - width / 2, right: center + width / 2, top, bottom: top + height });
const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
const covers = (bar: Box, x: number, y: number) => x > bar.left && x < bar.right && y > bar.top && y < bar.bottom;

test("the bar sits just above a level connector, clear of its label", () => {
  const label = { left: 560, right: 640, top: 385, bottom: 415 };
  const at = placeBeside(size, wide, spot([300, 400], [900, 400]), label);
  assert.equal(at.center, 600);
  assert.ok(at.top + size.height <= label.top && label.top - at.top - size.height < 24, JSON.stringify(at));
});

test("near every edge the bar stays in the open area and off the label and handles", () => {
  const narrow: Box = { left: 8, top: 60, right: 382, bottom: 700 };
  for (const [area, a, b] of [
    [wide, [20, 90], [260, 90]], [wide, [1000, 735], [1190, 735]], [wide, [30, 80], [30, 730]], [wide, [1180, 80], [1180, 730]],
    [wide, [100, 100], [1100, 700]], [wide, [560, 380], [600, 410]],
    [narrow, [195, 120], [195, 600]], [narrow, [30, 300], [360, 300]], [narrow, [20, 80], [370, 690]],
  ] as [Box, [number, number], [number, number]][]) {
    const line = spot(a, b);
    const label = { left: line.middle.x - 35, right: line.middle.x + 35, top: line.middle.y - 12, bottom: line.middle.y + 12 };
    const bar = boxOf(placeBeside(size, area, line, label));
    assert.ok(inside(bar, area), JSON.stringify({ a, b, bar }));
    assert.ok(!hits(bar, label), JSON.stringify({ a, b, bar, label }));
    for (const handle of line.handles) assert.ok(!covers(bar, handle.x, handle.y), JSON.stringify({ a, b, bar, handle }));
  }
});

test("with no room above, the bar is a centered row over the bottom dock", () => {
  const at = placeBeside(size, wide, spot([300, 100], [900, 100]));
  assert.deepEqual([at.center, at.top + size.height], [601, wide.bottom]);
  // Panned out of view, there is no line to sit above.
  assert.equal(placeBeside(size, wide, spot([300, -400], [900, -400])).top + size.height, wide.bottom);
  // The row gives way when the connector itself is down there.
  const short: Box = { left: 8, top: 70, right: 1194, bottom: 170 };
  const low = spot([500, 140], [700, 140]);
  const bar = boxOf(placeBeside(size, short, low));
  for (const handle of low.handles) assert.ok(!covers(bar, handle.x, handle.y), JSON.stringify(bar));
});

test("a crowded view puts the bar outside the shapes the line runs between", () => {
  const narrow: Box = { left: 8, top: 96, right: 382, bottom: 640 };
  const shapes = [[48, 284], [266, 284], [48, 401], [266, 401]].map(([left, top]) => ({ left, top, right: left + 76, bottom: top + 39 }));
  const line = [{ x: 304, y: 323 }, { x: 304, y: 362 }, { x: 86, y: 362 }, { x: 86, y: 401 }];
  const label = { left: 183, right: 207, top: 355, bottom: 369 };
  const bar = boxOf(placeBeside({ width: 312, height: 42 }, narrow,
    { key: "view", middle: { x: 195, y: 362 }, line, handles: [line[0], line[3], { x: 249, y: 362 }], shapes }, label));
  for (const box of [...shapes, label]) assert.ok(!hits(bar, box), JSON.stringify({ bar, box }));
});

test("the bar holds still for a style or route change and moves with the view or a covered label", () => {
  const first = placeBeside(size, wide, spot([300, 400], [900, 400]));
  const bent = spot([300, 400], [900, 400], { middle: { x: 600, y: 300 }, handles: [{ x: 300, y: 400 }, { x: 900, y: 400 }] });
  const { center, top } = placeBeside({ width: 200, height: 42 }, wide, bent, undefined, first);
  assert.deepEqual([center, top], [first.center, first.top]);
  assert.notEqual(placeBeside(size, wide, { ...spot([300, 600], [900, 600]), key: "panned" }, undefined, first).top, first.top);
  const grown = boxOf(first);
  assert.ok(!hits(boxOf(placeBeside(size, wide, spot([300, 400], [900, 400]), grown, first)), grown));
});
