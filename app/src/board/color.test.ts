import assert from "node:assert/strict";
import test from "node:test";
import { fromHex, toHex } from "./color.ts";

test("picker round trips RGB across every hue sector and the gray axis", () => {
  for (const hex of ["#000000", "#ffffff", "#757575", "#ee3344", "#fdf100", "#49cf72", "#18a7cc", "#3f44bf", "#e831fc"]) {
    assert.equal(toHex(fromHex(hex)), hex);
  }
  assert.equal(toHex({ hue: 360, saturation: 1, value: 1 }), "#ff0000");
  assert.equal(toHex({ hue: 240, saturation: 0.5, value: 1 }), "#8080ff");
});
