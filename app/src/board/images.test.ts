import assert from "node:assert/strict";
import test from "node:test";
import { maxImageBytes, pngSize } from "./image-data.ts";
import { corners, resized } from "./images.ts";
import { applyBatch, createBoard, imageIds, validateBoard } from "./model.ts";

const node = {
  type: "image" as const, id: "photo", assetId: "e".repeat(64), label: "Orbit",
  x: 40, y: 90, width: 240, height: 160,
};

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
