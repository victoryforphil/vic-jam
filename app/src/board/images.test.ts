import assert from "node:assert/strict";
import test from "node:test";
import { maxImageBytes, pngSize } from "./image-data.ts";
import { snapTarget } from "./connectors.ts";
import { anchor, bounds } from "./geometry.ts";
import { corners, resized } from "./images.ts";
import { applyBatch, createBoard, imageIds, undoBatch, validateBoard } from "./model.ts";
import { placementEdits, sectionBounds } from "./sections.ts";

const node = {
  type: "image" as const, id: "photo", assetId: "e".repeat(64), label: "Orbit",
  x: 40, y: 90, width: 240, height: 160,
};

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("image references survive JSON and cannot point to URLs, embedded data or non-image nodes", () => {
  const board = applyBatch(createBoard(), { baseRevision: 0, edits: [
    { type: "create", node }, { type: "create", node: { ...node, id: "copy" } },
  ] });
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.deepEqual([...imageIds(board)], [node.assetId]);
  for (const assetId of [undefined, "data:image/png;base64,AA==", "https://example.invalid/", "A".repeat(64)]) {
    assert.throws(() => validateBoard({ ...board, nodes: [{ ...node, assetId }] }), /asset ID/);
  }
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...node, type: "box" }] }), /cannot reference/);
});

test("all corners keep the opposite corner anchored and the image proportional", () => {
  for (const corner of corners) {
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    const bounds = { ...node, ...resized(node, { x: west ? 500 : -500, y: north ? 500 : -500 }, corner) };
    assert.equal(bounds.height, 48);
    assert.equal(bounds.width, 72);
    assert.equal(bounds.x + (west ? bounds.width : 0), node.x + (west ? node.width : 0));
    assert.equal(bounds.y + (north ? bounds.height : 0), node.y + (north ? node.height : 0));
  }
});

test("framing one image is reversible and leaves its asset, geometry and section alone", () => {
  const run = (board: ReturnType<typeof createBoard>, ...edits: Parameters<typeof applyBatch>[1]["edits"][number][]) =>
    applyBatch(board, { baseRevision: board.revision, edits });
  const section = { id: "refs", type: "section" as const, label: "Refs", x: 40, y: 90, width: 240, height: 160 };
  const start = run(createBoard(), { type: "create", node: section });
  const plain = run(start, ...placementEdits(start, node), { type: "create", node: { ...node, id: "copy" } });
  assert.equal("framed" in plain.nodes[1], false);
  const framed = run(plain, { type: "updateNode", id: node.id, patch: { framed: true } });
  // Flush with its section, so the mat overhangs. The image still belongs.
  assert.deepEqual(framed.nodes[1], { ...plain.nodes[1], framed: true });
  assert.equal(framed.nodes[1].parentId, "refs");
  assert.deepEqual(framed.nodes[2], plain.nodes[2]);
  assert.deepEqual(imageIds(framed), imageIds(plain));
  const visible = sectionBounds(framed, "refs"), card = bounds(framed.nodes[1]);
  assert.deepEqual([visible.x, visible.y], [card.x, card.y]);
  near(visible.height, card.height);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(framed))), framed);
  assert.deepEqual(undoBatch(framed, plain).nodes, plain.nodes);
  const removed = run(framed, { type: "updateNode", id: node.id, patch: { framed: undefined } });
  assert.deepEqual(removed.nodes, plain.nodes);
  assert.equal(JSON.stringify(removed.nodes), JSON.stringify(plain.nodes));
  assert.deepEqual(validateBoard({ ...plain, nodes: plain.nodes.map(n => n.assetId ? { ...n, framed: false } : n) }), plain);
  for (const bad of [{ ...node, framed: "yes" }, { ...section, framed: true }]) {
    assert.throws(() => validateBoard({ ...start, nodes: [bad] }), /framed/);
  }
});

test("connectors meet the card edge and resizing keeps its opposite corner fixed", () => {
  const card = { ...node, framed: true as const };
  const box = bounds(card);
  assert.ok(box.x < node.x);
  near(node.x - box.x, node.y - box.y);
  near(anchor(card, "left").x, box.x);
  near(anchor(card, "bottom").y, box.y + box.height);
  const inMat = { x: box.x + 1, y: 170 };
  assert.equal(snapTarget([card], "", inMat, 100), card);
  assert.equal(snapTarget([node], "", inMat, 100), undefined);
  for (const corner of corners) {
    const west = corner.endsWith("w"), north = corner.startsWith("n");
    // Drag along the card's own diagonal. The handle must follow the pointer exactly.
    const delta = { x: (west ? -0.5 : 0.5) * box.width, y: (north ? -0.5 : 0.5) * box.height };
    const next = { ...card, ...resized(card, delta, corner) };
    const after = bounds(next);
    near(next.width, 360);
    near(next.height, 240);
    near(after.x, box.x + (west ? delta.x : 0));
    near(after.y, box.y + (north ? delta.y : 0));
    near(after.width, 1.5 * box.width);
  }
});

test("reject invalid PNG containers and oversized dimensions before decoding", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), c => c.charCodeAt(0));
  assert.deepEqual(pngSize(png.buffer), { width: 1, height: 1 });
  assert.throws(() => pngSize(png.buffer.slice(0, -1)), /Invalid PNG/);
  assert.throws(() => pngSize(new ArrayBuffer(maxImageBytes + 1)), /8 MiB/);
  const view = new DataView(png.buffer);
  for (const [width, height] of [[0, 10], [8193, 1], [5000, 5000]]) {
    view.setUint32(16, width);
    view.setUint32(20, height);
    assert.throws(() => pngSize(png.buffer), /megapixels/);
  }
});
