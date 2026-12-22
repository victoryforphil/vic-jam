import assert from "node:assert/strict";
import test from "node:test";
import { endpointAt, snapTarget } from "./connectors.ts";
import { edgeEnds, makeEdge } from "./geometry.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type Board, type BoardNode, type Edit } from "./model.ts";
import { moveEdits, resizeEdits, subtree } from "./sections.ts";

const outer: BoardNode = { id: "outer", type: "section", label: "Outer", x: 0, y: 0, width: 1000, height: 600 };
const inner: BoardNode = { ...outer, id: "inner", label: "Inner", x: 100, y: 100, width: 400, height: 300, parentId: "outer" };
const box: BoardNode = { id: "box", type: "box", label: "Box", x: 108, y: 200, width: 100, height: 60, parentId: "inner" };
const nodes = [outer, inner, box];
const hit = (x: number, y: number, zoom = 1, fixed = "") => snapTarget(nodes, fixed, { x, y }, zoom)?.id;

test("connectors reach a section anywhere along its border, and never through its fill", () => {
  for (const zoom of [0.25, 1, 4]) {
    assert.equal(hit(700, -10 / zoom, zoom), "outer");
    assert.equal(hit(700, 10 / zoom, zoom), "outer");
    assert.equal(hit(700, 14 / zoom, zoom), undefined);
  }
  assert.equal(hit(300, 105), "inner");
  assert.equal(hit(300, 180), undefined);
  assert.equal(hit(300, 105, 1, "inner"), undefined);
  // Zoomed far out, the border's reach covers the whole section. Its middle stays open.
  assert.equal(snapTarget([outer, inner], "", { x: 300, y: 250 }, 0.05), undefined);
});

test("a child wins over the border behind it, and shared borders go to the smaller section", () => {
  assert.equal(hit(110, 230), "box");
  assert.equal(hit(100, 230), "box");
  assert.equal(hit(100, 350), "inner");
  const flush = { ...inner, x: 0 };
  for (const order of [[outer, flush], [flush, outer]]) assert.equal(snapTarget(order, "", { x: 0, y: 200 }, 1)?.id, "inner");
});

test("the border under the pointer picks the side, so a long frame doesn't jump to its end", () => {
  const side = (x: number, y: number) => {
    const end = endpointAt(outer, { x, y }, 1, "bent");
    return "side" in end && end.side;
  };
  assert.deepEqual([side(60, 3), side(60, 597), side(3, 60), side(1002, 580)], ["top", "bottom", "left", "right"]);
});

test("both ends stay on section borders through a parent move, resize, undo and reopen", () => {
  const run = (current: Board, edits: Edit[]) => applyBatch(current, { baseRevision: current.revision, edits });
  const far: BoardNode = { ...outer, id: "far", x: 1400, width: 200, height: 200 };
  for (const route of ["straight", "bent", "yarn"] as const) {
    const start = validateBoard({ ...createBoard(), nodes: [...nodes, far], edges: [
      { ...makeEdge("inner", "right", "far", "left", route), ...route === "yarn" && { toPin: { x: 0.5, y: 0.25 } } },
    ] });
    const ends = (current: Board) => edgeEnds(current.edges[0], new Map(current.nodes.map(node => [node.id, node])));
    const far1 = route === "yarn" ? { x: 1500, y: 50 } : { x: 1400, y: 100 };
    assert.deepEqual(ends(start), [{ x: 500, y: 250 }, far1]);
    const moved = run(start, moveEdits(start, subtree(start, "outer"), { x: 20, y: 40 }));
    assert.deepEqual(ends(moved), [{ x: 520, y: 290 }, far1]);
    const sized = run(moved, resizeEdits(moved, moved.nodes[1], { width: 500, height: 200 }));
    assert.deepEqual(ends(sized), [{ x: 620, y: 240 }, far1]);
    assert.deepEqual(ends(validateBoard(JSON.parse(JSON.stringify(sized)))), ends(sized));
    assert.deepEqual(ends(undoBatch(sized, moved)), ends(moved));
  }
});
