import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv";
import { exportGraph, type readGraph } from "./graph-export.ts";
import { validateBoard, type Board } from "./model.ts";

function json(path: string) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
}

const valid = new Ajv().compile<ReturnType<typeof readGraph>>(json("../../../docs/designs/graph-v1.schema.json"));
const board = validateBoard(json("../../test/graph-board.json"));

function read(snapshot: Board, sectionId?: string) {
  const graph = JSON.parse(exportGraph(snapshot, sectionId));
  assert.ok(valid(graph), JSON.stringify(valid.errors));
  return graph;
}

test("board and outer section reconstruct the same directed path and membership without rendering", () => {
  for (const scope of [undefined, "outer"]) {
    const graph = read(board, scope);
    assert.equal(graph.boardId, "rfc-18");
    assert.equal(graph.revision, 42);
    assert.deepEqual(graph.section, scope ? { id: scope, bounds: { x: -80, y: 0, width: 650, height: 340 } } : null);
    assert.deepEqual(graph.externalNodeIds, []);
    assert.equal(graph.nodes.length, 4);
    assert.deepEqual(graph.edges, board.edges);
    const nodes = new Map(graph.nodes.map(node => [node.id, node]));
    const [request] = graph.edges;
    assert.ok(typeof request.from === "string" && typeof request.to === "string");
    const gateway = nodes.get(request.from)!;
    const worker = nodes.get(request.to)!;
    assert.deepEqual([gateway.label, request.label, worker.label], ["Gateway", "POST", "Worker"]);
    assert.equal(gateway.x, -40);
    const parent = nodes.get(worker.parentId!)!;
    assert.equal(parent.label, "Validation");
    assert.equal(parent.parentId, gateway.parentId);
    assert.equal(nodes.get(parent.parentId!)?.label, "Request path");
  }
});

test("nested scope keeps incoming and outgoing references once, not outside records or unrelated edges", () => {
  const request = board.edges[0];
  const edges = [request, { ...request, id: "reply", from: "worker", to: "gateway" },
    { ...request, id: "other", from: "gateway", to: "outer", label: "private" }];
  const graph = read({ ...board, edges }, "inner");
  assert.deepEqual(graph.externalNodeIds, ["gateway", "outer"]);
  assert.deepEqual(graph.edges, [edges[1], request]);
  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.nodes[0].id, "inner");
  assert.equal(graph.nodes[0].parentId, "outer");
  assert.equal(graph.nodes[1].x, 305);
  assert.doesNotMatch(JSON.stringify(graph), /Gateway|Request path|private/);
  assert.equal(exportGraph({ ...board, edges }, "inner"),
    exportGraph({ ...board, nodes: [...board.nodes].reverse(), edges: [...edges].reverse() }, "inner"));
});

test("free endpoints stay as world coordinates rather than external node IDs", () => {
  const start = { x: 312, y: 100 }, outside = { x: 710, y: -20 };
  const edges: Board["edges"] = [
    { id: "free", from: start, to: outside, label: "", route: "straight" },
    { id: "on-worker", from: outside, to: "worker", toSide: "left", toPin: { x: 0.4, y: 0.2 }, label: "", route: "yarn" },
    { id: "off-gateway", from: "gateway", fromSide: "right", to: start, label: "", route: "straight" },
    { id: "outside", from: outside, to: { x: 720, y: 0 }, label: "", route: "straight" },
  ];
  const graph = read({ ...board, edges }, "inner");
  assert.deepEqual(graph.edges, [edges[0], edges[2], { ...edges[1], color: "#a82f36" }]);
  assert.deepEqual(graph.externalNodeIds, ["gateway", "outer"]);
  assert.equal(valid({ ...graph, edges: [{ ...edges[0], fromSide: "right" }] }), false);
});

test("section, shape and edge runs keep plain fallbacks but never export link destinations", () => {
  const href = "https://example.test/path?token=secret";
  const snapshot = validateBoard({
    ...board,
    nodes: board.nodes.map(node => {
      if (node.id === "inner") return { ...node, runs: [{ text: "Validation", marks: ["Bold"], href }] };
      if (node.id === "worker") return { ...node, runs: [
        { text: "Work", typeface: "Technical", fontSize: 18 }, { text: "er", href },
      ] };
      return node;
    }),
    edges: [{ ...board.edges[0], runs: [{ text: "POST", code: true, href }] }],
  });
  const graph = read(snapshot, "inner");
  for (const item of [...graph.nodes, ...graph.edges]) {
    assert.equal(item.runs?.map(run => run.text).join(""), item.label);
  }
  assert.deepEqual(graph.nodes[0].runs, [{ text: "Validation", marks: ["Bold"] }]);
  assert.deepEqual(graph.nodes[1].runs, [{ text: "Work", typeface: "Technical", fontSize: 18 }, { text: "er" }]);
  assert.deepEqual(graph.edges[0].runs, [{ text: "POST", code: true }]);
  assert.doesNotMatch(JSON.stringify(graph), /href|secret|example\.test/);
  assert.equal(valid({ ...graph, edges: snapshot.edges }), false);
  assert.equal(snapshot.edges[0].runs?.[0].href, href);
});

test("image references need no local bytes and omit editor metadata", () => {
  const assetId = "a".repeat(64);
  const image = { ...board.nodes[3], type: "image" as const, assetId, fill: "secret", label: "Diagram" };
  const snapshot = { ...board, title: "secret", nodes: [...board.nodes, { ...image, id: "a" }, { ...image, id: "b" }] };
  const graph = read(snapshot, "inner");
  assert.deepEqual(graph.assets, [{ id: assetId, kind: "image" }]);
  assert.equal(graph.nodes[0].assetId, assetId);
  assert.doesNotMatch(JSON.stringify(graph), /secret/);
  assert.equal(valid({ ...graph, token: "secret" }), false);
  assert.equal(valid({ ...graph, graphVersion: 2 }), false);
  graph.nodes[0].assetId = undefined;
  assert.equal(valid(graph), false);
  const reference = { ...graph.nodes[0], type: "link", label: "" };
  assert.ok(valid({ ...graph, nodes: [reference], edges: [] }));
  reference.label = "https://example.test/?token=secret";
  assert.equal(valid({ ...graph, nodes: [reference], edges: [] }), false);
});

test("missing references are not external and invalid scope never falls back to board", () => {
  for (const id of ["missing", "worker", ""]) assert.throws(() => exportGraph(board, id), /Unknown section/);
  assert.throws(() => exportGraph({ ...board, nodes: board.nodes.filter(n => n.id !== "gateway") }, "inner"), /missing endpoint/);
  assert.throws(() => exportGraph({ ...board, nodes: board.nodes.slice(1) }), /section parent/);
  assert.throws(() => exportGraph({ ...board, formatVersion: 2 } as unknown as Board), /Unsupported/);
  const huge = { ...board.nodes[0], x: Number.MAX_VALUE, width: Number.MAX_VALUE };
  assert.throws(() => exportGraph({ ...board, nodes: [huge], edges: [] }, huge.id), /bounds/);
});
