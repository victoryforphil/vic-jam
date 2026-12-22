import assert from "node:assert/strict";
import test from "node:test";
import { bounds, edgeEnds } from "./geometry.ts";
import { applyBatch, createBoard, undoBatch, type BoardNode } from "./model.ts";
import { pathPoints } from "./paths.ts";
import { corners, resized, type Corner } from "./resize.ts";
import { resizeEdits } from "./sections.ts";

const base = { id: "item", label: "Item", x: 40, y: 90, width: 240, height: 160 };
const photo = { ...base, type: "image", assetId: "a".repeat(64) } as const;
const drawing = { ...base, type: "drawing", drawingId: "sketch" } as const;
const path: BoardNode = { ...base, type: "path", path: { points: [{ x: 0, y: 0, out: { x: 0.5, y: 0.25 } }, { x: 1, y: 1 }] } };
const link = { ...base, type: "link", label: "https://example.com" } as const;
const cases: [BoardNode, number, number, number, number][] = [
  ...(["section", "box", "diamond", "ellipse"] as const).map(type =>
    [{ ...base, type }, 260, 172, 64, 44] satisfies [BoardNode, number, number, number, number]),
  [{ ...base, type: "symbol", symbol: "folder" }, 260, 172, 64, 44],
  [{ ...base, type: "symbol", symbol: "unknown-symbol" }, 260, 172, 64, 44],
  [{ ...base, type: "symbol", symbol: "server", width: 64, height: 64 }, 84, 84, 24, 24],
  [path, 260, 172, 1, 1],
  [link, 260, 172, 160, 68],
  [{ ...link, preview: { title: "Example", description: "Preview" } }, 260, 172, 160, 122],
];
const signs: Record<Corner, [number, number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };

function assertAnchor(node: BoardNode, next: BoardNode, corner: Corner) {
  const [dx, dy] = signs[corner];
  const anchor = (item: BoardNode) => {
    const box = bounds(item);
    return [box.x + (dx < 0 ? box.width : 0), box.y + (dy < 0 ? box.height : 0)];
  };
  const before = anchor(node), after = anchor(next);
  assert.ok(after.every((value, i) => Math.abs(value - before[i]) < 1e-9), `${corner}: ${before} moved to ${after}`);
}

for (const corner of corners) {
  test(`${corner} keeps its opposite corner fixed through growth and minimum clamp`, () => {
    const [dx, dy] = signs[corner];
    for (const [node, width, height, minW, minH] of cases) {
      const next = { ...node, ...resized(node, { x: 20 * dx, y: 12 * dy }, corner) };
      assert.deepEqual([next.width, next.height], [width, height]);
      assertAnchor(node, next, corner);
      const clamped = { ...node, ...resized(node, { x: -500 * dx, y: -400 * dy }, corner) };
      assert.deepEqual([clamped.width, clamped.height], [minW, minH]);
      assertAnchor(node, clamped, corner);
      assert.deepEqual(resized(clamped, { x: -100 * dx, y: -100 * dy }, corner),
        { x: clamped.x, y: clamped.y, width: minW, height: minH });
    }
    for (const node of [photo, { ...photo, framed: true as const }, drawing]) {
      const box = bounds(node);
      const next = { ...node, ...resized(node, { x: box.width / 2 * dx, y: box.height / 2 * dy }, corner) };
      assert.deepEqual([next.width, next.height], [360, 240]);
      assertAnchor(node, next, corner);
      const clamped = { ...node, ...resized(node, { x: -500 * dx, y: -400 * dy }, corner) };
      assert.deepEqual([clamped.width, clamped.height], node.type === "drawing" ? [8, 16 / 3] : [72, 48]);
      assertAnchor(node, clamped, corner);
    }
  });
}

test("resizing a path leaves its normalized Bézier data editable", () => {
  const next = { ...path, ...resized(path, { x: -20, y: -12 }, "nw") };
  assert.deepEqual(pathPoints(next), [{ x: 20, y: 78, out: { x: 150, y: 121 } }, { x: 280, y: 250 }]);
});

test("north-west resize batches nested membership with geometry and keeps a yarn pin attached", () => {
  const outer = { id: "outer", type: "section", label: "Outer", x: 0, y: 0, width: 500, height: 400 } as const;
  const inner = { ...base, id: "inner", type: "section", parentId: outer.id } as const;
  const child = { ...base, id: "child", type: "box", parentId: inner.id, x: 50, y: 100, width: 64, height: 44 } as const;
  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [
    ...[outer, inner, child].map(node => ({ type: "create" as const, node })),
    { type: "connect", edge: { id: "thread", from: inner.id, fromSide: "left", fromPin: { x: 0, y: 0 },
      to: { x: 0, y: 0 }, route: "yarn", label: "" } },
  ] });
  const next = applyBatch(board, { baseRevision: board.revision,
    edits: resizeEdits(board, inner, resized(inner, { x: 80, y: 60 }, "nw")) });
  assert.deepEqual(next.nodes[2], { ...child, parentId: outer.id });
  assert.deepEqual(next.edges, board.edges);
  assert.deepEqual(edgeEnds(next.edges[0], new Map(next.nodes.map(node => [node.id, node])))[0], { x: 120, y: 150 });
  const undone = undoBatch(next, board);
  assert.deepEqual(undone.nodes, board.nodes);
  assert.deepEqual(undoBatch(undone, next).nodes, next.nodes);
});
