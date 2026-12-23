import assert from "node:assert/strict";
import test from "node:test";
import { hexToHsv, hsvToHex, parseHex } from "./color-math.ts";
import { editGesture, typedNumber } from "./edit-gesture.ts";

function sink() {
  const log: string[] = [];
  return { log, preview: (value?: number) => log.push("preview:" + value), commit: (value: number) => log.push("commit:" + value) };
}

test("a continuous gesture previews every step and commits only the last value once", () => {
  const s = sink();
  const g = editGesture<number>(s);
  g.update(10); g.update(20); g.update(35);
  assert.equal(g.active, true);
  assert.equal(g.commit(), true);
  assert.deepEqual(s.log.filter(line => line.startsWith("commit")), ["commit:35"]);
  assert.deepEqual(s.log.slice(0, 3), ["preview:10", "preview:20", "preview:35"]);
  assert.equal(s.log.at(-2), "preview:undefined");
  assert.equal(g.commit(), false);
});

test("cancel restores the original, writes nothing and ignores the rest of the drag", () => {
  const s = sink();
  const g = editGesture<number>(s);
  g.update(5);
  assert.equal(g.cancel(), true);
  g.update(6); g.update(7);
  assert.equal(g.active, false);
  assert.equal(g.commit(), false);
  assert.deepEqual(s.log, ["preview:5", "preview:undefined"]);
  g.update(8);
  assert.equal(g.commit(), true);
  assert.equal(s.log.at(-1), "commit:8");
  assert.equal(g.cancel(), false);
});

test("typing can fall back to the committed value and then resume", () => {
  const s = sink();
  const g = editGesture<number>(s);
  g.update(3);
  g.cancel(false);
  g.update(4);
  assert.equal(g.commit(), true);
  assert.equal(s.log.at(-1), "commit:4");
});

test("separate gestures commit separately so each is its own undo step", () => {
  const s = sink();
  const g = editGesture<number>(s);
  g.update(1); g.commit(); g.update(2); g.commit();
  assert.deepEqual(s.log.filter(line => line.startsWith("commit")), ["commit:1", "commit:2"]);
});

test("typed numbers outside the range or not whole are rejected", () => {
  assert.equal(typedNumber("24", 8, 256), 24);
  for (const text of ["", " ", "7", "257", "abc", "12.5", "NaN", "1e9"]) assert.equal(typedNumber(text, 8, 256), undefined, text);
  assert.equal(typedNumber("2.5", 1, 16, false), 2.5);
});

test("hex entry accepts 3 or 6 digits, with or without a hash, and nothing else", () => {
  assert.equal(parseHex("#ABC"), "#aabbcc");
  assert.equal(parseHex(" 22735a "), "#22735a");
  assert.equal(parseHex("#22735"), undefined);
  assert.equal(parseHex("#2273"), undefined);
  assert.equal(parseHex("#22735g"), undefined);
  assert.equal(parseHex(""), undefined);
  for (const hex of ["#48a48b", "#ff0000", "#ffffff", "#000000", "#336699"]) assert.equal(hsvToHex(hexToHsv(hex)), hex);
});
