import assert from "node:assert/strict";
import test from "node:test";
import { historyTraces } from "./panel-data.ts";

const source = { id: "primary", label: "Primary", state: "live", value: 4, samples: [1, 2, 3, 4] } as const;
const stream = { ...source, samples: [...source.samples] };

test("the lookback includes both endpoints and pads unavailable history", () => {
  const [trace] = historyTraces([stream], new Set(), 5, 0);
  assert.deepEqual(trace.samples, [null, null, 1, 2, 3, 4]);
  assert.equal(trace.signal, 1);
});

test("held history leaves a trailing gap without moving or duplicating samples", () => {
  const [trace] = historyTraces([stream], new Set(["primary"]), 4, 2);
  assert.deepEqual(trace.samples, [2, 3, 4, null, null]);
  assert.equal(trace.hidden, true);
  assert.deepEqual(historyTraces([stream], new Set(), 4, 5)[0].samples, [null, null, null, null, null]);
});
