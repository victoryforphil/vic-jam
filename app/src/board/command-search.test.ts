import assert from "node:assert/strict";
import test from "node:test";
import type { Command } from "../components/instrument/command-palette";
import { paletteShortcut, rankCommands } from "./command-search.ts";
import { searchShapes } from "./shapes.ts";

const command = (label: string, keywords = "", disabled = false): Command =>
  ({ id: label, label, keywords, disabled, group: "Board", run() {} });

test("finds every library shape by its picker name", () => {
  const commands = searchShapes("").flatMap(group => group.assets).map(asset => command(`Add ${asset.name}`, asset.aliases.join(" ")));
  assert.ok(commands.length > 20);
  for (const item of commands) assert.ok(rankCommands(commands, item.label).some(hit => hit.id === item.id), item.label);
});

test("ranks names over aliases and skipped letters, with unavailable actions last", () => {
  const commands = [command("Share"), command("Save JSON", "download"), command("Undo", "", true), command("Settings", "preferences")];
  const ids = (query: string) => rankCommands(commands, query).map(hit => hit.id);
  assert.deepEqual(ids("sv jsn"), ["Save JSON"]);
  assert.deepEqual(ids("prefer"), ["Settings"]);
  assert.equal(ids("s")[0], "Share");
  assert.deepEqual(ids("zzz"), commands.map(item => item.id));
});

test("takes only the platform's plain Ctrl/Cmd+K", () => {
  const key = { key: "k", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: false, defaultPrevented: false };
  assert.ok(paletteShortcut(key, false));
  assert.ok(!paletteShortcut(key, true));
  assert.ok(!paletteShortcut({ ...key, defaultPrevented: true }, false));
  assert.ok(!paletteShortcut({ ...key, shiftKey: true }, false));
});
