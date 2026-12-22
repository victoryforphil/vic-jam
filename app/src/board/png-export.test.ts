import assert from "node:assert/strict";
import test from "node:test";
import { fileName } from "./files.ts";
import { copyPng, fitsPng } from "./png-export.ts";

test("scaled output respects both canvas side and area limits", () => {
  assert.equal(fitsPng(16_384, 1024), true);
  assert.equal(fitsPng(16_385, 1), false);
  assert.equal(fitsPng(1, 16_385), false);
  assert.equal(fitsPng(4096, 4097), false);
  assert.equal(fitsPng(0, 100), false);
});

test("starts the clipboard write before rendering and preserves the PNG promise", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "ClipboardItem");
  class Item {
    data: Record<string, Promise<Blob>>;
    constructor(data: Record<string, Promise<Blob>>) { this.data = data; }
  }
  Object.defineProperty(globalThis, "ClipboardItem", { configurable: true, value: Item });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "ClipboardItem", original);
    else Reflect.deleteProperty(globalThis, "ClipboardItem");
  });
  const write = t.mock.fn(async ([item]: Item[]) => { await item.data["image/png"]; });
  t.mock.getter(globalThis, "navigator", () => ({ clipboard: { write } }));
  const pending = Promise.resolve().then(() => new Blob([], { type: "image/png" }));
  const copy = copyPng(pending);
  assert.equal(write.mock.callCount(), 1);
  assert.equal(write.mock.calls[0].arguments[0][0].data["image/png"], pending);
  await copy;

  write.mock.mockImplementation(async () => { throw new DOMException("Denied", "NotAllowedError"); });
  await assert.rejects(copyPng(pending), /Save as PNG/);
  await assert.rejects(copyPng(Promise.reject(new Error("Image unavailable"))), /Image unavailable/);
});

test("PNG file suggestions strip paths without splitting Unicode characters", () => {
  assert.equal(fileName("../Validation / 検証", ".png"), "Validation  検証.png");
  const title = "a".repeat(59) + "𐐀";
  assert.equal(fileName(title + "!", ".png"), title + ".png");
});
