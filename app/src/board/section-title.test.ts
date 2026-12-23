import assert from "node:assert/strict";
import { test } from "node:test";
import { exportSvg } from "./svg-export.ts";
import type { Board, BoardNode } from "./model.ts";

const title = "Ingestion pipeline, retries and backfill ownership for the quarter";
const section: BoardNode = { id: "section", type: "section", label: title, x: 0, y: 0, width: 320, height: 260 };
const box: BoardNode = { id: "box", type: "box", label: "Worker", parentId: "section", x: 40, y: 40, width: 160, height: 80 };
const svg = (...nodes: BoardNode[]) => exportSvg({ formatVersion: 1, id: "titles", title: "Titles", revision: 1, nodes, edges: [] } as Board, "section");
const words = (picture: string) => picture.split('id="node-section"')[1].split("</g>").join("").split('id="node-')[0];

test("a picture keeps a whole section title when nothing is under it", async () => {
  const picture = words(await svg(section, { ...box, y: 160 }));
  assert.match(picture, /quarter/);
  assert.doesNotMatch(picture, /…|<title>/);
});

test("a title that would run under an item or out of its section ends in an ellipsis and keeps its full text", async () => {
  for (const picture of [await svg(section, box), await svg({ ...section, width: 64, height: 44 })]) {
    assert.ok(picture.includes(`<title>${title}</title>`));
    assert.match(picture, />…<\/tspan>/);
    assert.equal(picture.split(`<title>`)[1].split("</title>")[1].includes("quarter"), false);
  }
});
