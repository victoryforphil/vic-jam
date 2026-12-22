import assert from "node:assert/strict";
import test from "node:test";
import { readableInk, resolveAppearance } from "./theme.ts";

test("system follows OS changes while explicit appearances are stable", () => {
  assert.equal(resolveAppearance("system", true), "dark");
  assert.equal(resolveAppearance("system", false), "light");
  assert.equal(resolveAppearance("light", true), "light");
  assert.equal(resolveAppearance("dark", false), "dark");
});

test("ink tracks authored luminance including middle gray and saturated colors", () => {
  assert.equal(readableInk(), "#000");
  assert.equal(readableInk("invalid"), "#000");
  assert.equal(readableInk("#FFFFFF"), "#000");
  assert.equal(readableInk("#000000"), "#fff");
  assert.equal(readableInk("#757575"), "#fff");
  assert.equal(readableInk("#767676"), "#000");
  assert.equal(readableInk("#0000ff"), "#fff");
  assert.equal(readableInk("#00FF00"), "#000");
});
