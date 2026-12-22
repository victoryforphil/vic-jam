import assert from "node:assert/strict";
import test from "node:test";
import { dataQuality, formatAge, formatShortAge, linkState } from "./shell-state.ts";

const live = { hasSnapshot: true, error: "", paused: false };

test("link state reflects initial connection, pause and failure", () => {
  assert.equal(linkState({ ...live, hasSnapshot: false }), "connecting");
  assert.equal(linkState(live), "online");
  assert.equal(linkState({ ...live, paused: true }), "paused");
  assert.equal(linkState({ ...live, paused: true, error: "down" }), "offline");
});

test("quality distinguishes missing, fresh, stale and intentionally held data", () => {
  assert.equal(dataQuality({ ...live, hasSnapshot: false, error: "down" }), "empty");
  assert.equal(dataQuality({ ...live, ageMs: 3000 }), "live");
  assert.equal(dataQuality({ ...live, error: "down" }), "stale");
  assert.equal(dataQuality({ ...live, error: "down", paused: true }), "stale");
  assert.equal(dataQuality({ ...live, ageMs: 3001 }), "stale");
  assert.equal(dataQuality({ ...live, paused: true, ageMs: 3001 }), "live");
});

test("ages use a stable width and cap at 99 hours", () => {
  assert.equal(formatAge(0), "00:00:00");
  assert.equal(formatAge(42000), "00:00:42");
  assert.equal(formatAge(3661000), "01:01:01");
  assert.equal(formatAge(101 * 3600000), "99:59:59");
  assert.equal(formatAge(undefined), "—");
});

test("short ages use seconds, minutes and hours", () => {
  assert.equal(formatShortAge(42000), "42 s");
  assert.equal(formatShortAge(249000), "4 min");
  assert.equal(formatShortAge(7210000), "2 h");
});
