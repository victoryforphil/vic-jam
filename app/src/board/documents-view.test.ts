import assert from "node:assert/strict";
import test from "node:test";
import { documentsView } from "./documents-view.ts";

test("Documents opens as a gallery until List is chosen", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(documentsView.read(storage), "gallery");
  documentsView.write("list", storage);
  assert.equal(documentsView.read(storage), "list");
  documentsView.write("gallery", storage);
  assert.equal(documentsView.read(storage), "gallery");
});

test("blocked storage still opens a gallery", t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  t.after(() => before ? Object.defineProperty(globalThis, "localStorage", before) : Reflect.deleteProperty(globalThis, "localStorage"));
  assert.equal(documentsView.read(), "gallery");
  assert.doesNotThrow(() => documentsView.write("list"));
});
