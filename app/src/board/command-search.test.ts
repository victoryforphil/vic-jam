import assert from "node:assert/strict";
import test from "node:test";
import { paletteShortcut, rankCommands, type Entry } from "./command-search.ts";
import { searchShapes } from "./shapes.ts";

const command = (name: string, keywords = "", disabled = false, path = "File"): Entry =>
  ({ id: name, name, label: `${path} / ${name}`, keywords, disabled, group: path, run() {} });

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
  // The category path narrows a search without ranking above the name.
  assert.deepEqual(rankCommands([command("Dark", "", false, "View / Theme"), command("Light", "", false, "View / Theme")], "dark theme")
    .map(hit => hit.label), ["View / Theme / Dark"]);
});

test("takes K alone or with the platform's command key, never during IME composition", () => {
  const key = { key: "k", keyCode: 75, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: false, defaultPrevented: false };
  const alone = { ...key, ctrlKey: false };
  assert.ok(paletteShortcut(alone, false) && paletteShortcut(alone, true));
  assert.ok(!paletteShortcut({ ...alone, isComposing: true }, false));
  assert.ok(!paletteShortcut({ ...alone, keyCode: 229 }, false));
  assert.ok(!paletteShortcut({ ...alone, key: "o" }, false));
  assert.ok(paletteShortcut(key, false));
  assert.ok(!paletteShortcut(key, true));
  assert.ok(!paletteShortcut({ ...key, defaultPrevented: true }, false));
  assert.ok(!paletteShortcut({ ...key, shiftKey: true }, false));
});
