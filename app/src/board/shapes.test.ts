import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
// @ts-expect-error The asset tools are plain JavaScript.
import { bundle } from "../../../assets/shapes/tools/app.mjs";
import { adjacentCenter, anchor, edgeEnds, makeEdge, makeShape } from "./geometry.ts";
import { readGraph } from "./graph-export.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode } from "./model.ts";
import { resizeEdits } from "./sections.ts";
import { assets } from "./shape-assets.ts";
import { replacement, searchShapes, shapeId } from "./shapes.ts";
import { exportSvg } from "./svg-export.ts";

const shape = (id: string, x: number, label = "") => ({ ...makeShape(id, { x, y: 100 }), id, label });
const nodes = [shape("cylinder", 100, "Orders"), shape("server", 400, "Worker"), shape("parallelogram", 700, "Input"),
  { ...shape("cylinder", 1000), id: "future", symbol: "quantum-link" }];
const board: Board = validateBoard({ ...createBoard("Mixed", "mixed"), nodes, edges: [
  { ...makeEdge("cylinder", "right", "server", "left", "bent"), id: "read" },
  { ...makeEdge("server", "right", "parallelogram", "left", "yarn"), id: "string", toPin: { x: 0.5, y: 0.25 } },
] });
const first = (query: string) => searchShapes(query)[0]?.assets[0]?.id;

test("the picker includes the native Box alongside the 111 shipped assets", () => {
  assert.equal(readFileSync(new URL("shape-assets.ts", import.meta.url), "utf8"), bundle());
  assert.equal(assets.length, 111);
  assert.equal(searchShapes("").reduce((sum, group) => sum + group.assets.length, 0), 112);
  assert.equal(first("box"), "box");
});

test("search covers names, synonyms, several words and AWS services", () => {
  assert.equal(first("server"), "server");
  assert.equal(first("  Load-BALANCER "), "load-balancer");
  assert.equal(first("etl"), "transform");
  assert.equal(first("aws glue"), "transform");
  for (const [query, id] of [["s3", "object-storage"], ["lambda", "function"], ["login", "authentication"], ["decision", "diamond"], ["process", "rectangle"]]) {
    assert.ok(searchShapes(query)[0].assets.slice(0, 4).some(asset => asset.id === id), query);
  }
  assert.ok(searchShapes("aws")[0].assets.length >= assets.filter(asset => asset.aws).length);
  assert.deepEqual(searchShapes("zzzz"), []);
});

const aircraft = ["airliner", "light-aircraft", "helicopter", "quadcopter", "cargo-drone", "fixed-wing-uav", "vtol", "delivery-drone"];

test("aircraft are grouped in the picker and answer to everyday names", () => {
  assert.deepEqual(searchShapes("").find(group => group.id === "aviation")?.assets.map(asset => asset.id), aircraft);
  const found = (query: string) => searchShapes(query).flatMap(group => group.assets.map(asset => asset.id)).sort();
  for (const query of ["aviation", "aircraft"]) assert.deepEqual(found(query), [...aircraft].sort(), query);
  for (const [query, ids] of [
    ["airplane", ["airliner", "light-aircraft"]],
    ["drone", ["cargo-drone", "delivery-drone", "fixed-wing-uav", "quadcopter", "vtol"]],
    ["UAV", ["cargo-drone", "delivery-drone", "fixed-wing-uav", "quadcopter", "vtol"]],
    ["multicopter", ["cargo-drone", "quadcopter"]],
    ["VTOL", ["cargo-drone", "helicopter", "quadcopter", "vtol"]],
    ["fixed wing", ["airliner", "delivery-drone", "fixed-wing-uav", "light-aircraft"]],
    ["zipline", ["delivery-drone"]],
  ] as const) assert.deepEqual(found(query), ids, query);
  for (const [query, id] of [["airplane", "airliner"], ["helicopter", "helicopter"], ["quadcopter", "quadcopter"],
    ["fixed wing", "fixed-wing-uav"], ["vtol", "vtol"], ["delivery", "delivery-drone"], ["cargo drone", "cargo-drone"]]) {
    assert.equal(first(query), id, query);
  }
});

test("aircraft place as icons, reopen and export with their artwork", async () => {
  const fleet = aircraft.map((id, i) => ({ ...shape(id, i * 120, id), id }));
  assert.ok(fleet.every(node => node.width === 64 && node.height === 64));
  const saved = validateBoard({ ...createBoard("Fleet", "fleet"), nodes: fleet, edges: [
    { ...makeEdge("vtol", "right", "delivery-drone", "left", "straight"), id: "handoff" },
  ] });
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(saved))), saved);
  const svg = await exportSvg(saved);
  for (const id of aircraft) {
    const { art } = assets.find(asset => asset.id === id)!;
    assert.ok(svg.includes(art), id);
  }
  assert.match(svg, /id="edge-handoff"/);
  assert.doesNotMatch(svg, /undefined|NaN/);
});

test("symbols round trip, unknown IDs survive and malformed ones fail", () => {
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.equal(board.nodes[3].symbol, "quantum-link");
  const parse = (patch: object) => validateBoard({ ...board, nodes: [{ ...nodes[0], ...patch }], edges: [] });
  for (const symbol of [undefined, "", "A", "../x", "a".repeat(65), "<svg>", 4]) assert.throws(() => parse({ symbol }), /symbol ID/);
  assert.throws(() => parse({ type: "box" }), /cannot name a symbol/);
  for (const id of ["box", "ellipse", "diamond"]) {
    const node = makeShape(id, { x: 0, y: 0 });
    assert.notEqual(node.type, "symbol");
    assert.equal(shapeId(node), id);
  }
});

test("connectors meet the artwork, not the corner of its box", () => {
  const slanted = board.nodes[2];
  const left = anchor(slanted, "left");
  assert.ok(left.x > slanted.x && left.x < slanted.x + 40);
  assert.ok(Math.abs(anchor(slanted, "left", 10).x - (left.x - 10)) < 1e-9);
  assert.deepEqual(anchor(board.nodes[1], "right"), { x: 432, y: 100 });
  // A box added beside a small icon gets its own size and the usual gap.
  assert.deepEqual(adjacentCenter([], board.nodes[1], "right", { width: 168, height: 96 }), { x: 432 + 96 + 84, y: 100 });
});

test("replacing artwork keeps text, fill, center, sides and pins in one undo step", () => {
  function swap(from: Board, node: BoardNode, id: string) {
    const { kind, box } = replacement(node, id);
    return applyBatch(from, { baseRevision: from.revision, edits: [...resizeEdits(from, node, box), { type: "updateNode", id: node.id, patch: kind }] });
  }
  const start = applyBatch(board, { baseRevision: 0, edits: [{ type: "updateNode", id: "parallelogram", patch: { width: 300, height: 140, fill: "#ffefac" } }] });
  const node = start.nodes[2];
  const next = swap(start, node, "document");
  assert.deepEqual(next.nodes[2], { ...node, symbol: "document" });
  assert.deepEqual(next.edges, start.edges);
  assert.deepEqual(edgeEnds(next.edges[1], new Map(next.nodes.map(item => [item.id, item])))[1], { x: node.x + 150, y: node.y + 35 });
  const icon = swap(next, next.nodes[2], "database").nodes[2];
  assert.deepEqual([icon.width, icon.height, icon.x + 32, icon.label, icon.fill], [64, 64, node.x + 150, "Input", "#ffefac"]);
  assert.equal("symbol" in swap(next, next.nodes[2], "diamond").nodes[2], false);
  assert.deepEqual(undoBatch(next, start).nodes, start.nodes);
});

test("proportional shapes start square even when drawn in a rectangular box", () => {
  assert.equal(makeShape("star", { x: 0, y: 0 }, { width: 200, height: 90 }).height, 200);
});

test("SVG draws artwork, labels and placeholders without foreign markup", async () => {
  const svg = await exportSvg(board);
  assert.match(svg, /id="node-cylinder"><svg [^>]*viewBox="4 4 168 96" preserveAspectRatio="none"/);
  assert.match(svg, /id="label-server"><rect [^>]*\/>.*Worker/);
  assert.match(svg, /id="node-future"><rect [^>]*stroke-dasharray.*quantum-link/);
  assert.doesNotMatch(svg, /undefined|NaN|<script|href=/);
  for (const asset of assets) {
    const one = { ...makeShape(asset.id, { x: 0, y: 0 }), id: "one", label: "T" };
    assert.match(await exportSvg(validateBoard({ ...board, nodes: [one], edges: [] })), />T</);
  }
});

test("graph JSON names every symbol and flags unknown ones", () => {
  const valid = new Ajv().compile<ReturnType<typeof readGraph>>(JSON.parse(readFileSync(new URL("../../../docs/designs/graph-v1.schema.json", import.meta.url), "utf8")));
  const graph = readGraph(board);
  const copy: ReturnType<typeof readGraph> = JSON.parse(JSON.stringify(graph));
  assert.equal(valid(copy), true, JSON.stringify(valid.errors));
  const symbols = Object.fromEntries(copy.nodes.map(node => [node.id, [node.symbol, node.symbolName]]));
  assert.deepEqual(symbols.server, ["server", "Server"]);
  assert.deepEqual(symbols.future, ["quantum-link", null]);
  assert.equal(valid({ ...copy, nodes: copy.nodes.map(node => ({ ...node, type: "box" })) }), false);
});
