import assert from "node:assert/strict";
import test from "node:test";
import { snapTarget } from "./connectors.ts";
import { createBoardFiles } from "./files.ts";
import { layerOrder, layerShortcut } from "./layers.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type BoardNode } from "./model.ts";

function node(id: string, parentId?: string, type: BoardNode["type"] = "box"): BoardNode {
  return { id, parentId, type, x: 20, y: 20, width: 80, height: 40, label: id };
}
const base = ["z", "y", "d", "b", "c", "a"].map(id => node(id));
const pick = (...ids: string[]) => new Set(ids);
const ids = (nodes: BoardNode[]) => nodes.map(node => node.id);

test("all four operations preserve each sibling band's selected and untouched relative order", () => {
  assert.deepEqual(layerOrder(base, pick("y"), "forward"), ["z", "d", "y", "b", "c", "a"]);
  assert.deepEqual(layerOrder(base, pick("y"), "backward"), ["y", "z", "d", "b", "c", "a"]);
  assert.deepEqual(layerOrder(base, pick("y"), "front"), ["z", "d", "b", "c", "a", "y"]);
  assert.deepEqual(layerOrder(base, pick("c", "a", "y"), "forward"), ["z", "d", "y", "b", "c", "a"]);
  assert.deepEqual(layerOrder(base, pick("c", "b", "y"), "backward"), ["y", "z", "b", "c", "d", "a"]);
  assert.deepEqual(layerOrder(base, pick("b", "d", "z"), "front"), ["y", "c", "a", "z", "d", "b"]);
  assert.deepEqual(layerOrder(base, pick("a", "b", "y"), "back"), ["y", "b", "a", "z", "d", "c"]);
  assert.deepEqual(ids(base), ["z", "y", "d", "b", "c", "a"]);
});

test("full selections, boundaries and connector-only selections are no-ops", () => {
  for (const order of ["forward", "front"] as const) {
    assert.equal(layerOrder(base, pick("c", "a"), order), undefined);
    assert.equal(layerOrder(base, pick(...ids(base)), order), undefined);
  }
  for (const order of ["backward", "back"] as const) {
    assert.equal(layerOrder(base, pick("z", "y"), order), undefined);
    assert.equal(layerOrder(base, pick("wire"), order), undefined);
  }
});

test("overlapping shapes, nested frames and independent sibling sets round trip with stable IDs and history", async () => {
  const nodes = [node("a1", "outer"), node("b1", "other"), node("outer", undefined, "section"), node("a2", "outer"),
    node("inner", "outer", "section"), node("b2", "other"), node("other", undefined, "section"), node("deep", "inner"),
    node("root"), node("inner2", "outer", "section")];
  const board = validateBoard({ ...createBoard(), nodes, edges: [
    { id: "wire", from: "a1", to: "b2", fromSide: "right", toSide: "top", route: "bent", label: "Crossing" },
  ] });
  const order = layerOrder(board.nodes, pick("b1", "a1", "outer", "inner", "deep", "wire", "root"), "forward")!;
  assert.deepEqual(order, ["a2", "b2", "other", "a1", "inner2", "b1", "outer", "deep", "root", "inner"]);
  const reordered = applyBatch(board, { baseRevision: 0, edits: [{ type: "reorderNodes", ids: order }] });
  assert.deepEqual(reordered.nodes, order.map(id => board.nodes.find(n => n.id === id)));
  assert.deepEqual(reordered.edges, board.edges);
  for (const zoom of [0.5, 2]) {
    const siblings = (list: BoardNode[]) => list.filter(n => n.parentId === "outer");
    assert.equal(snapTarget(siblings(board.nodes), undefined, { x: 45, y: 38 }, zoom)?.id, "a2");
    assert.equal(snapTarget(siblings(reordered.nodes), undefined, { x: 45, y: 38 }, zoom)?.id, "a1");
  }
  let before = board, current = reordered;
  for (let i = 0; i < 3; i++) {
    before = undoBatch(current, before);
    assert.deepEqual(ids(before.nodes), ids(board.nodes));
    current = applyBatch(before, { baseRevision: before.revision, edits: [{ type: "reorderNodes", ids: order }] });
    assert.deepEqual(ids(current.nodes), order);
  }
  const disk = new Map<string, string>();
  const storage = { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, value: string) => { disk.set(key, value); } };
  const files = createBoardFiles(validateBoard, storage);
  const opened = await files.open(new File([files.serialize(current)], "synthetic.vicjam.json"));
  assert.deepEqual(opened, current);
  await files.save(current);
  assert.deepEqual(createBoardFiles(validateBoard, storage).load(), current);
  assert.throws(() => applyBatch(current, { baseRevision: current.revision,
    edits: [{ type: "reorderNodes", ids: [...order.slice(1), order[1]] }] }), /exactly once/);
});

test("FigJam shortcuts distinguish platform, direction, and one-step vs. extreme", () => {
  for (const mac of [false, true]) {
    const press = (key: string, mods = {}) => layerShortcut({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods }, mac)?.order;
    const mod = mac ? { metaKey: true } : { ctrlKey: true };
    assert.equal(press("]", mod), "forward");
    assert.equal(press("[", mod), "backward");
    assert.equal(press("]"), "front");
    assert.equal(press("["), "back");
    assert.equal(press("]", mac ? { ctrlKey: true } : { metaKey: true }), undefined);
    assert.equal(press("[", { ...mod, altKey: true }), undefined);
    assert.equal(press("]", { ...mod, shiftKey: true }), undefined);
  }
});
