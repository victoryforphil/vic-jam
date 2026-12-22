import assert from "node:assert/strict";
import test from "node:test";
import { creationYarn, styledShape } from "./creation-style.ts";
import { makeEdge } from "./geometry.ts";
import { createBoard, validateBoard } from "./model.ts";
import { exportSvg } from "./svg-export.ts";
import { readableInk, resolveAppearance } from "./theme.ts";

test("System Dark creation stores distinct fills and keeps authored paint readable on reopen and export", async () => {
  const dark = resolveAppearance("system", true);
  const at = { x: 0, y: 0 };
  const create = (type: string, x: number, label: string, fill?: string) =>
    ({ ...styledShape(type, { x, y: 0 }, undefined, dark, fill), label });
  const box = create("box", 0, "Start"), ellipse = create("ellipse", 210, "Next");
  const decision = create("diamond", 420, "Decide"), symbol = create("document", 630, "Document");
  const section = create("section", 0, "Frame"), authored = create("box", 840, "Custom", "#F6CE90");
  const defaults = [box, ellipse, decision, symbol, section];
  assert.equal(new Set(defaults.map(node => node.fill)).size, defaults.length);
  assert.ok(defaults.every(node => !!node.fill && readableInk(node.fill) === "#fff"));
  assert.equal(authored.fill, "#F6CE90");
  assert.equal(styledShape("box", at, undefined, "light").fill, "#ffffff");
  assert.equal(styledShape("section", at, undefined, "light").fill, undefined);
  assert.equal(creationYarn("light"), undefined);

  const arrow = makeEdge(box.id, "right", ellipse.id, "left", "straight");
  const yarn = { ...makeEdge(ellipse.id, "right", decision.id, "left", "yarn"), color: creationYarn(dark) };
  const reopened = validateBoard(JSON.parse(JSON.stringify({ ...createBoard(), nodes: [...defaults, authored], edges: [arrow, yarn] })));
  assert.deepEqual(reopened.nodes.map(node => node.fill), [...defaults, authored].map(node => node.fill));
  assert.equal(reopened.edges[1].color, yarn.color);
  const svg = await exportSvg(reopened);
  assert.ok(svg.includes(`fill="${box.fill}"`));
  assert.match(svg, /<text [^>]*fill="#fff"[^>]*>.*Start/);
  assert.match(svg, /marker-end="url\(#arrow\)"/);
  assert.ok(yarn.color && svg.includes(`stroke="${yarn.color}"`));
});
