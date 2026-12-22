import assert from "node:assert/strict";
import test from "node:test";
import { edgeEnds, edgePath, type Point } from "./geometry.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type BoardEdge, type BoardNode } from "./model.ts";
import { crossedThreshold, dragRect, marqueeItems, selectionBounds, toggleItem } from "./selection.ts";
import { moveEdits, movingNodes } from "./sections.ts";

const section: BoardNode = { id: "section", type: "section", x: 0, y: 0, width: 300, height: 220, label: "Section" };
const child: BoardNode = { id: "child", type: "section", parentId: section.id, x: 40, y: 40, width: 140, height: 120, label: "Nested" };
const box: BoardNode = { id: "box", type: "box", parentId: child.id, x: 80, y: 80, width: 50, height: 40, label: "Box" };
const peer: BoardNode = { ...box, id: "peer", parentId: undefined, x: 360, y: 140 };
const edge: BoardEdge = { id: "edge", from: box.id, fromSide: "right", to: peer.id, toSide: "left", route: "bent", label: "Test" };
const nodes = [box, peer, child, section];
const byId = new Map(nodes.map(node => [node.id, node]));
const wire = (link = edge) => ({ link, path: edgePath(link, ...edgeEnds(link, byId)) });
const fromScreen = (p: Point, zoom: number) => ({ x: (p.x - 25) / zoom, y: (p.y + 42) / zoom });

test("marquee overlaps shape bounds in all four directions, while nested frames require enclosure", () => {
  for (const zoom of [0.5, 2]) {
    const project = (x: number, y: number) => ({ x: x * zoom + 25, y: y * zoom - 42 });
    for (const endpoints of [[60, 70, 90, 110], [90, 70, 60, 110], [60, 110, 90, 70], [90, 110, 60, 70]]) {
      const [x, y, endX, endY] = endpoints;
      const rect = dragRect(fromScreen(project(x, y), zoom), fromScreen(project(endX, endY), zoom));
      assert.deepEqual([...marqueeItems(nodes, [wire()], rect)], [box.id]);
    }
    assert.equal(crossedThreshold({ x: 4 / zoom, y: 0 }, zoom), false);
    assert.equal(crossedThreshold({ x: 3 / zoom, y: 3 / zoom }, zoom), true);
  }
  const nested = dragRect({ x: 40, y: 40 }, { x: 180, y: 160 });
  assert.deepEqual([...marqueeItems(nodes, [wire()], nested)], [box.id, child.id, edge.id]);
  const everything = dragRect({ x: -10, y: -10 }, { x: 410, y: 220 });
  assert.deepEqual([...marqueeItems(nodes, [wire()], everything)], [...nodes.map(node => node.id), edge.id]);
});

test("marquee hits route segments, not their empty bounds, with additive selection and framed extents", () => {
  const prior = new Set([peer.id, edge.id]);
  const bend = dragRect({ x: 240, y: 100 }, { x: 250, y: 102 });
  assert.deepEqual([...marqueeItems(nodes, [wire()], bend)], [edge.id]);
  const miss = dragRect({ x: 142, y: 140 }, { x: 180, y: 145 });
  assert.equal(marqueeItems(nodes, [wire()], miss).size, 0);
  const diagonal = wire({ ...edge, route: "straight" });
  assert.equal(marqueeItems(nodes, [diagonal], miss).size, 0);
  const chord = dragRect({ x: 235, y: 125 }, { x: 255, y: 135 });
  assert.deepEqual([...marqueeItems(nodes, [diagonal], chord)], [edge.id]);
  const yarn = wire({ ...edge, route: "yarn" });
  const { x, y } = yarn.path;
  assert.equal(marqueeItems(nodes, [yarn], chord).size, 0);
  assert.deepEqual([...marqueeItems(nodes, [yarn], dragRect({ x: x - 2, y: y - 2 }, { x: x + 2, y: y + 2 }))], [edge.id]);
  assert.deepEqual([...marqueeItems(nodes, [wire()], bend, prior)], [...prior]);
  assert.deepEqual([...toggleItem(prior, edge.id)], [peer.id]);
  assert.deepEqual([...toggleItem(prior, box.id)], [peer.id, edge.id, box.id]);
  assert.deepEqual([...prior], [peer.id, edge.id]);
  const image = { ...box, type: "image", framed: true } as const;
  assert.deepEqual([...marqueeItems([image], [], dragRect({ x: 78, y: 95 }, { x: 79, y: 99 }))], [image.id]);
  assert.deepEqual(selectionBounds(nodes, [wire()], new Set([edge.id, box.id])), { x: 80, y: 80, width: 280, height: 80 });
});

test("a selected ancestor, descendant, peer and connector move in one edit batch without detachment", () => {
  const destination = { ...section, id: "destination", x: 500, width: 570, height: 250 };
  const board = validateBoard({ ...createBoard(), nodes: [...nodes, destination], edges: [edge] });
  const selected = new Set([section.id, box.id, peer.id, edge.id]);
  const ids = movingNodes(board, selected);
  assert.deepEqual(ids, new Set(nodes.map(node => node.id)));
  assert.equal(movingNodes(board, new Set([edge.id])).size, 0);
  const delta = { x: 510, y: 15 };
  const edits = moveEdits(board, ids, delta);
  assert.equal(edits.filter(edit => edit.type === "move").length, ids.size);
  const moved = applyBatch(board, { baseRevision: 0, edits });
  assert.deepEqual(moved.nodes.slice(0, -1).map(node => [node.x, node.y, node.parentId]), [
    [590, 95, child.id], [870, 155, destination.id], [550, 55, section.id], [510, 15, destination.id],
  ]);
  assert.deepEqual(moved.edges, board.edges);
  assert.deepEqual(undoBatch(moved, board).nodes, board.nodes);
});
