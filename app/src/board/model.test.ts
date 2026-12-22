import assert from "node:assert/strict";
import test from "node:test";
import { applyBatch, createBoard, undoBatch, validateBoard } from "./model.ts";
import type { Board, BoardEdge, BoardNode, Edit, EditBatch, Label } from "./model.ts";

const gateway: BoardNode = {
  id: "gateway", type: "box", x: -64, y: 50, width: 120, height: 90, label: "Gateway",
};
const worker: BoardNode = { ...gateway, id: "worker", x: 180, label: "Worker", fill: "#d8f6ef" };
const arrow: BoardEdge = {
  id: "post", from: "gateway", to: "worker", fromSide: "right", toSide: "left", route: "bent", label: "POST",
};

function run(board: Board, ...edits: Edit[]) {
  return applyBatch(board, { baseRevision: board.revision, edits });
}

function fixture() {
  return run(createBoard("RFC", "request-path"),
    { type: "create", node: gateway }, { type: "create", node: worker }, { type: "connect", edge: arrow });
}

test("version 1 round trips absolute coordinates, identity, labels and side anchors", () => {
  const document = fixture();
  assert.deepEqual(document, {
    formatVersion: 1, id: "request-path", title: "RFC", revision: 1, nodes: [gateway, worker], edges: [arrow],
  });
  const json = JSON.stringify(document);
  const restored = validateBoard(JSON.parse(json));
  assert.deepEqual(restored, document);
  assert.equal(JSON.stringify(restored), json);
  assert.notEqual(createBoard().id, createBoard().id);
});

test("mixed label runs survive edits, JSON and undo on nodes and connectors", () => {
  const patch: Label = {
    label: "Gate\n入口 🚦",
    runs: [
      { text: "Gate", marks: ["Bold", "Underline"], fontSize: 24 },
      { text: "\n入口 ", typeface: "Bookish" },
      { text: "🚦", href: "https://example.org/jobs", code: true },
    ],
  };
  const before = run(fixture(), { type: "updateNode", id: gateway.id, patch }, { type: "updateEdge", id: arrow.id, patch });
  assert.deepEqual(before.nodes[0].runs, patch.runs);
  assert.deepEqual(before.edges[0].runs, patch.runs);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(before))), before);
  const moved = run(before, { type: "move", id: gateway.id, x: 42, y: 0 });
  assert.deepEqual(moved.nodes[0].runs, patch.runs);
  const plain = run(moved, { type: "label", id: arrow.id, label: "GET" });
  assert.equal(plain.edges[0].runs, undefined);
  assert.deepEqual(undoBatch(plain, moved).edges[0], before.edges[0]);
});

test("reject untrusted links, invalid styles and runs that disagree with plain text", () => {
  const board = fixture();
  for (const href of ["javascript:alert(1)", "data:text/html,foo", "https://a:b@example.org", "//example.org",
    "https://", "https://example.org\n", "https:\\\\evil.org", "file:///etc/passwd", 42]) {
    assert.throws(() => validateBoard({ ...board, edges: [{ ...arrow, runs: [{ text: "POST", href }] }] }), /href/);
  }
  for (const runs of [null, [], [{ text: "" }], [{ text: "Gate" }], [{ text: "Gateway!" }],
    ...[{ fontSize: 257 }, { typeface: "Arial" }, { code: "true" }, { marks: ["Italic", "Italic"] }, { html: "<b>" }]
      .map(style => [{ text: "Gateway", ...style }])]) {
    assert.throws(() => validateBoard({ ...board, nodes: [{ ...gateway, runs }, worker] }), /runs/);
  }
});

test("rejects unsupported versions, transient fields and malformed records", () => {
  const board = fixture();
  assert.throws(() => validateBoard(null), /object/);
  assert.throws(() => validateBoard({ ...board, formatVersion: 2 }), /formatVersion/);
  assert.throws(() => validateBoard({ ...board, camera: {} }), /camera/);
  assert.throws(() => validateBoard({ ...board, revision: -1 }), /revision/);
  assert.throws(() => validateBoard({ ...board, edges: null }), /arrays/);
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...gateway, width: 0 }] }), /positive/);
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...gateway, x: Infinity }] }), /finite/);
  assert.throws(() => validateBoard({ ...board, nodes: [{ ...gateway, type: "future" }] }), /type/);
  assert.throws(() => validateBoard({ ...board, edges: [{ ...arrow, id: "worker" }] }), /Duplicate/);
  assert.throws(() => validateBoard({ ...board, edges: [{ ...arrow, toSide: "middle" }] }), /toSide/);
  assert.throws(() => validateBoard({ ...board, edges: [{ ...arrow, to: "gateway" }] }), /itself/);
});

test("failed edits leave all originals untouched and reject absent targets", () => {
  const board = fixture();
  assert.throws(() => run(board,
    { type: "move", id: "gateway", x: 84, y: 11 },
    { type: "label", id: "post", label: "PUT" },
    { type: "updateEdge", id: "post", patch: { to: "missing" } }), /post.*missing endpoint missing/);
  assert.deepEqual(board, fixture());
  assert.throws(() => run(board, { type: "create", node: gateway }), /Duplicate/);
  assert.throws(() => run(board, { type: "delete", id: "unknown" }), /Unknown object/);
  assert.throws(() => run(board, { type: "move", id: "post", x: 0, y: 0 }), /Unknown object/);
  assert.throws(() => run(board, { type: "label", id: "unknown", label: "" }), /Unknown object/);
  assert.throws(() => run(board), /empty/);
});

test("connected creation is one revision, rejects duplicate replay and undoes as a unit", () => {
  const before = run(createBoard(), { type: "create", node: gateway });
  const batch: EditBatch = {
    baseRevision: before.revision, edits: [{ type: "create", node: worker }, { type: "connect", edge: arrow }],
  };
  const after = applyBatch(before, batch);
  assert.equal(after.revision, 2);
  assert.throws(() => applyBatch(after, batch), /Stale board revision 1.*2/);
  assert.deepEqual(after.nodes, [gateway, worker]);
  assert.deepEqual(after.edges, [arrow]);
  const undone = undoBatch(after, before);
  assert.deepEqual(undone, { ...before, revision: 3 });
  assert.throws(() => applyBatch(undone, batch), /Stale/);
  assert.throws(() => undoBatch(undone, before), /preceding/);
  assert.throws(() => undoBatch(after, { ...before, id: "unrelated" }), /preceding/);
});

test("relabel, resize, reconnect and move retain endpoint identity through deletion and undo", () => {
  const edited = run(fixture(),
    { type: "title", title: "Next" },
    { type: "move", id: "gateway", x: -123.5, y: 8 },
    { type: "label", id: "worker", label: "Service\n入口" },
    { type: "label", id: "post", label: "GET" },
    { type: "updateNode", id: "worker", patch: { width: 150, type: "diamond" } },
    { type: "updateEdge", id: "post", patch: { toSide: "top", route: "straight" } });
  assert.equal(edited.title, "Next");
  assert.deepEqual(edited.nodes[0], { ...gateway, x: -123.5, y: 8 });
  assert.deepEqual(edited.nodes[1], { ...worker, width: 150, type: "diamond", label: "Service\n入口" });
  assert.deepEqual(edited.edges[0], { ...arrow, toSide: "top", route: "straight", label: "GET" });
  const removed = run(edited, { type: "delete", id: "worker" });
  assert.deepEqual(removed.edges, []);
  assert.deepEqual(removed.nodes, [edited.nodes[0]]);
  assert.deepEqual(undoBatch(removed, edited).edges, edited.edges);
  assert.deepEqual(run(edited, { type: "delete", id: "post" }).nodes, edited.nodes);
});

test("nested sections reject cycles and preserve child geometry on ungroup", () => {
  const section: BoardNode = { ...gateway, type: "section", id: "outer", width: 600, height: 500 };
  const board = run(fixture(),
    { type: "create", node: section },
    { type: "create", node: { ...section, id: "inner", parentId: "outer" } },
    { type: "updateNode", id: worker.id, patch: { parentId: "inner" } });
  assert.throws(() => run(board, { type: "updateNode", id: "outer", patch: { parentId: "inner" } }), /cycle/);
  assert.throws(() => run(board, { type: "updateNode", id: "outer", patch: { parentId: "worker" } }), /section parent/);
  assert.throws(() => run(board, { type: "updateNode", id: "inner", patch: { parentId: "absent" } }), /absent/);
  const ungrouped = run(board, { type: "delete", id: "inner" });
  assert.deepEqual(ungrouped.nodes[1], { ...worker, parentId: "outer" });
  assert.deepEqual(ungrouped.edges, [arrow]);
  assert.deepEqual(run(ungrouped, { type: "delete", id: "outer" }), { ...fixture(), revision: 4 });
});

test("whole-label styles survive edits and portable JSON without changing the text", () => {
  const before = fixture();
  const formatted = run(before,
    {type:"updateNode",id:gateway.id,patch:{marks:["Bold","Uppercase"]}},
    {type:"updateEdge",id:arrow.id,patch:{marks:["Italic","Strikethrough","Underline"]}},
    {type:"label",id:gateway.id,label:"Web client"},
  );
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(formatted))), formatted);
  assert.equal(formatted.nodes[0].label, "Web client");
  assert.deepEqual(formatted.nodes[0].marks, ["Bold","Uppercase"]);
  assert.deepEqual(formatted.edges[0].marks, ["Italic","Strikethrough","Underline"]);
  assert.deepEqual(undoBatch(formatted,before),{...before, revision: formatted.revision + 1});
  assert.equal(run(formatted,{type:"updateEdge",id:arrow.id,patch:{marks:[]}}).edges[0].marks,undefined);
});

test("invalid styles are rejected without mutating unstyled boards", () => {
  const board = fixture();
  for (const marks of ["Bold", ["Bold","Bold"], ["unknown"], [false], null]) {
    assert.throws(() => validateBoard({...board,nodes:[{...gateway,marks},worker]}), /marks/);
    assert.throws(() => validateBoard({...board,edges:[{...arrow,marks}]}), /marks/);
  }
  assert.deepEqual(validateBoard(board),board);
});

test("font choices travel with nodes and connectors and reject arbitrary CSS", () => {
  const before = fixture();
  const board = run(before,
    { type: "updateNode", id: gateway.id, patch: { typeface: "Bookish", fontSize: 24, marks: ["Bold"] } },
    { type: "updateEdge", id: arrow.id, patch: { typeface: "Technical", fontSize: 17 } });
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(board))), board);
  assert.equal(board.nodes[0].typeface, "Bookish");
  assert.equal(board.edges[0].fontSize, 17);
  assert.deepEqual(undoBatch(board, before).nodes, before.nodes);
  for (const patch of [{ typeface: "url(bad)" }, ...[null, "24", 0, 9.2, 257, Infinity].map(fontSize => ({ fontSize }))]) {
    assert.throws(() => validateBoard({ ...before, nodes: [{ ...gateway, ...patch }, worker] }), /typeface|fontSize/);
    assert.throws(() => validateBoard({ ...before, edges: [{ ...arrow, ...patch }] }), /typeface|fontSize/);
  }
});
