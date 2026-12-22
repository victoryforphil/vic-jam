import assert from "node:assert/strict";
import test from "node:test";
import { snapTarget } from "./connectors.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { moveEdits, placementEdits, resizeEdits, sectionBounds, subtree } from "./sections.ts";

function frame(id: string, x: number, width: number, parentId?: string): BoardNode {
  return { id, type: "section", label: id, x, y: 0, width, height: 200, parentId };
}
function run(board: Board, edits: Edit[]) {
  return applyBatch(board, { baseRevision: board.revision, edits });
}
const outer = frame("RFC", 0, 600);
const inner = frame("Plan", 100, 400, outer.id);
const child = frame("Validation", 150, 200, inner.id);
const box: BoardNode = { ...frame("Worker", 200, 100, child.id), type: "box", y: 60, height: 80 };
const board = validateBoard({ ...createBoard(), nodes: [box, child, inner, outer, frame("Other", 700, 500)],
  edges: [
    { id: "a", from: child.id, to: box.id, fromSide: "right", toSide: "right", route: "bent", label: "Retry" },
    { id: "b", from: box.id, to: "Other", fromSide: "right", toSide: "left", route: "straight", label: "OK" },
  ] });

test("three levels move once in reverse file order; save, undo and promote preserve geometry and links", () => {
  const moved = run(board, moveEdits(board, outer, subtree(board, outer.id), { x: -22, y: 45 }));
  assert.deepEqual(moved.nodes.map(n => [n.x, n.y]), [[178, 105], [128, 45], [78, 45], [-22, 45], [700, 0]]);
  assert.deepEqual(moved.edges, board.edges);
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(moved))), moved);
  assert.deepEqual(undoBatch(moved, board).nodes, board.nodes);
  const removed = run(board, [{ type: "delete", id: inner.id }]);
  assert.deepEqual(removed.nodes[1], { ...child, parentId: outer.id });
  assert.deepEqual(removed.nodes[0], box);
  assert.deepEqual(removed.edges, board.edges);
});

test("delete with content removes the whole subtree and incident arrows in one undo step", () => {
  const unrelated = { ...box, id: "Overlap", parentId: outer.id };
  const keep = { ...board.edges[1], id: "keep", from: unrelated.id };
  const before = validateBoard({ ...board, nodes: [...board.nodes, unrelated], edges: [...board.edges, keep] });
  const after = run(before, [{ type: "delete", id: inner.id, withContents: true }]);
  assert.deepEqual(after.nodes.map(n => n.id), [outer.id, "Other", unrelated.id]);
  assert.deepEqual(after.edges, [keep]);
  const restored = undoBatch(after, before);
  assert.deepEqual(restored.nodes, before.nodes);
  assert.deepEqual(restored.edges, before.edges);
});

test("independent reparent keeps internal offsets, leaves ancestors and crossing edge alone", () => {
  const moved = run(board, moveEdits(board, child, subtree(board, child.id), { x: 600, y: 0 }));
  assert.deepEqual(moved.nodes[1], { ...child, x: 750, parentId: "Other" });
  assert.deepEqual(moved.nodes[0], { ...box, x: 800 });
  assert.deepEqual(moved.nodes.slice(2), board.nodes.slice(2));
  assert.deepEqual(moved.edges, board.edges);
  assert.deepEqual(sectionBounds(moved, child.id), { x: 750, y: 0, width: 232, height: 200 });
  assert.throws(() => run(board, [{ type: "updateNode", id: outer.id, patch: { parentId: child.id } }]), /cycle/);
});

test("inclusive boundary, deepest then frontmost overlapping sibling, no inference on legacy load", () => {
  const overlap = run(board, placementEdits(board, frame("Front", 200, 200)));
  const placed = run(overlap, placementEdits(overlap, { ...box, id: "New" }));
  assert.equal(placed.nodes.at(-1)?.parentId, "Front");
  assert.equal(placed.nodes[0].parentId, child.id);
  const partial = run(placed, placementEdits(placed, { ...box, id: "Partial", x: -0.01 }));
  assert.equal(partial.nodes.at(-1)?.parentId, undefined);
  const legacy = validateBoard({ ...createBoard(), nodes: [{ ...box, parentId: undefined }, outer] });
  assert.equal(legacy.nodes[0].parentId, undefined);
  assert.equal(snapTarget(legacy.nodes, "source", { x: 240, y: 100 }, 1)?.id, box.id);
  assert.equal(snapTarget(legacy.nodes, "source", { x: 440, y: 100 }, 1), undefined);
});

test("enclose, shrink and grow without scaling or adopting a descendant as parent", () => {
  const wrapped = run(board, placementEdits(board, frame("Wrap", 90, 420)));
  assert.equal(wrapped.nodes[2].parentId, "Wrap");
  assert.equal(wrapped.nodes[1].parentId, inner.id);
  const shrunk = run(board, resizeEdits(board, child, { width: 100, height: 200 }));
  assert.deepEqual(shrunk.nodes[0], { ...box, parentId: inner.id });
  const grown = run(shrunk, resizeEdits(shrunk, shrunk.nodes[1], { width: 200, height: 200 }));
  assert.deepEqual(grown.nodes, board.nodes);
  const legacy = validateBoard({ ...board, nodes: board.nodes.map(n => n === board.nodes[1] ? { ...n, x: -50, width: 800 } : n) });
  assert.equal(run(legacy, moveEdits(legacy, outer, subtree(legacy, outer.id), { x: 1, y: 0 })).nodes[3].parentId, undefined);
  assert.deepEqual(sectionBounds(legacy, outer.id), { x: -50, y: 0, width: 832, height: 200 });
});
