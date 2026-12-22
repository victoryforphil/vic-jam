import assert from "node:assert/strict";
import test from "node:test";
import { makeNode } from "./geometry.ts";
import { groupEdits, toggleGroup, ungroupEdits, withGroups } from "./groups.ts";
import { applyBatch, createBoard, validateBoard } from "./model.ts";
import { pathPoints, pathShape } from "./paths.ts";
import { exportSvg } from "./svg-export.ts";

const points = [{ x: 100, y: 100, out: { x: 100, y: 20 } }, { x: 200, y: 100, in: { x: 200, y: 20 } }, { x: 150, y: 180 }];
function pen(id: string, closed: boolean) {
  const { box, path } = pathShape(points, closed);
  return { ...makeNode("path", { x: 0, y: 0 }), ...box, id, label: "", fill: closed ? "#ffefac" : undefined, stroke: "#a82f36", path };
}

test("paths keep editable geometry, style and exact curve bounds", async () => {
  const board = validateBoard(JSON.parse(JSON.stringify({ ...createBoard("Pen"), nodes: [pen("open", false), pen("closed", true)] })));
  assert.equal(board.nodes[0].y, 40);
  pathPoints(board.nodes[0]).forEach((point, i) => assert.ok(Math.abs(point.x - points[i].x) + Math.abs(point.y - points[i].y) < 1e-9));
  const svg = await exportSvg(board);
  assert.match(svg, /id="node-open"><path d="M100 100C[^"Z]*" fill="none" stroke="#a82f36"/);
  assert.match(svg, /id="node-closed"><path d="[^"]*Z" fill="#ffefac"/);
  for (const patch of [{ path: undefined }, { path: { points: [{ x: 0, y: 0 }] } }, { stroke: "url(#x)" }, { type: "box" }]) {
    assert.throws(() => validateBoard({ ...board, nodes: [{ ...board.nodes[0], ...patch }] }));
  }
});

test("groups change membership only", () => {
  const board = validateBoard({ ...createBoard("Group"), nodes: [pen("a", false), { ...makeNode("box", { x: 0, y: 0 }), id: "b" }, pen("c", true)] });
  const next = applyBatch(board, { baseRevision: 0, edits: groupEdits(board.nodes, new Set(["a", "c"])) });
  assert.deepEqual([...withGroups(next.nodes, new Set(["a"]))], ["a", "c"]);
  assert.deepEqual([...toggleGroup(next.nodes, new Set(["a", "b", "c"]), "c")], ["b"]);
  assert.deepEqual(groupEdits(next.nodes, new Set(["a", "c"])), []);
  const back = applyBatch(next, { baseRevision: 1, edits: ungroupEdits(next.nodes, new Set(["a", "c"])) });
  assert.deepEqual(validateBoard(JSON.parse(JSON.stringify(back))).nodes, board.nodes);
});
