import assert from "node:assert/strict";
import test from "node:test";
import { alignCommands, alignEdits, alignUnits, type Align } from "./align.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode } from "./model.ts";

function node(id: string, x: number, y: number, width: number, height: number, extra: Partial<BoardNode> = {}): BoardNode {
  return { id, type: "box", label: id, x, y, width, height, ...extra };
}
const board = (nodes: BoardNode[], edges: Board["edges"] = []) => validateBoard({ ...createBoard(), nodes, edges });
function run(current: Board, ids: string[], align: Align) {
  const edits = alignEdits(current, new Set(ids), align);
  return edits.length ? applyBatch(current, { baseRevision: current.revision, edits }) : current;
}
const at = (current: Board, id: string) => {
  const { x, y } = current.nodes.find(item => item.id === id)!;
  return [x, y];
};

test("six alignments use the selection's bounds and respect different sizes", () => {
  const start = board([node("a", 0, 0, 100, 40), node("b", 200, 100, 60, 80)]);
  const expected: Record<Align, number[][]> = {
    left: [[0, 0], [0, 100]], center: [[80, 0], [100, 100]], right: [[160, 0], [200, 100]],
    top: [[0, 0], [200, 0]], middle: [[0, 70], [200, 50]], bottom: [[0, 140], [200, 100]],
  };
  for (const { align } of alignCommands) {
    const next = run(start, ["a", "b"], align);
    assert.deepEqual([at(next, "a"), at(next, "b")], expected[align], align);
    assert.equal(next.revision, start.revision + 1);
    assert.deepEqual(undoBatch(next, start).nodes, start.nodes);
    assert.deepEqual(alignEdits(next, new Set(["a", "b"]), align), []);
  }
});

test("groups and sections move whole, descendants move once, and connectors stay attached", () => {
  const edge = { id: "e", from: "inner", fromSide: "right", to: "c", toSide: "left", route: "bent", label: "" } as const;
  const start = board([
    node("section", 100, 0, 300, 200, { type: "section" }),
    node("nested", 120, 20, 200, 150, { type: "section", parentId: "section" }),
    node("inner", 150, 50, 50, 50, { parentId: "nested" }),
    node("b", 500, 300, 50, 50, { groupId: "g" }), node("c", 600, 340, 50, 50, { groupId: "g" }),
  ], [edge]);
  const all = new Set(["section", "inner", "b", "c"]);
  assert.deepEqual(alignUnits(start.nodes, all).map(unit => unit.map(item => item.id)), [["section"], ["b", "c"]]);
  const next = run(start, [...all], "right");
  assert.deepEqual(["section", "nested", "inner", "b", "c"].map(id => at(next, id)[0]), [350, 370, 400, 500, 600]);
  assert.deepEqual(next.edges, start.edges);
  assert.equal(next.nodes.find(item => item.id === "inner")?.parentId, "nested");
});

test("one unit has nothing to align, and overlapping selected sections don't adopt each other", () => {
  const group = board([node("a", 0, 0, 50, 50, { groupId: "g" }), node("b", 90, 90, 50, 50, { groupId: "g" })]);
  assert.deepEqual(alignEdits(group, new Set(["a", "b"]), "left"), []);
  const twins = board([node("a", 0, 0, 200, 200, { type: "section" }), node("b", 300, 0, 200, 200, { type: "section" })]);
  const next = run(twins, ["a", "b"], "left");
  assert.deepEqual(next.nodes.map(item => [item.x, item.parentId]), [[0, undefined], [0, undefined]]);
});
