import assert from "node:assert/strict";
import test from "node:test";
import { bounds, edgeEnds } from "./geometry.ts";
import { groupBox, scaledBox, scaleEdits, scaleGroup, scaleMembers } from "./group-resize.ts";
import { activeDrill, groupScope, selectedGroup, ungroupEdits, withGroups } from "./groups.ts";
import { applyBatch, createBoard, undoBatch, type Board, type BoardNode, type Edit } from "./model.ts";
import { corners, resized } from "./resize.ts";
import { movingNodes } from "./sections.ts";

const box = (id: string, x: number, y: number, extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id, type: "box", label: id, x, y, width: 100, height: 60, groupId: "g", ...extra });
const nodes = [box("a", 100, 100), box("b", 300, 200)];
const ids = new Set(["a", "b"]);
const frame = groupBox(nodes, ids)!;

test("the group box covers every member", () => {
  assert.deepEqual(frame, { x: 100, y: 100, width: 300, height: 160 });
});

test("each corner keeps its opposite corner fixed and clamps at a usable minimum", () => {
  const fixed = { nw: [400, 260], ne: [100, 260], se: [100, 100], sw: [400, 100] } as const;
  for (const corner of corners) {
    const sign = { x: corner.endsWith("w") ? -1 : 1, y: corner.startsWith("n") ? -1 : 1 };
    for (const [dx, dy] of [[60, 40], [-5000, -5000]]) {
      const next = scaledBox(frame, { x: dx * sign.x, y: dy * sign.y }, corner);
      const anchor = [corner.endsWith("w") ? next.x + next.width : next.x, corner.startsWith("n") ? next.y + next.height : next.y];
      assert.deepEqual(anchor, fixed[corner], corner);
      assert.ok(next.width >= 48 && next.height >= 48, `${corner} stays usable`);
    }
  }
  // A group already smaller than the minimum never grows when shrunk.
  assert.equal(scaledBox({ x: 0, y: 0, width: 20, height: 20 }, { x: -100, y: -100 }, "se").width, 20);
});

test("members scale about the fixed corner", () => {
  const placed = scaleMembers(nodes, ids, frame, { x: 300, y: 160 }, "se");
  assert.deepEqual(placed.get("a"), { x: 100, y: 100, width: 200, height: 120 });
  assert.deepEqual(placed.get("b"), { x: 500, y: 300, width: 200, height: 120 });
  const west = scaleMembers(nodes, ids, frame, { x: -150, y: 0 }, "nw");
  // The right edge stays at 400.
  const b = west.get("b")!;
  assert.equal(b.x + b.width, 400);
  assert.equal(west.get("a")!.x, 400 - (400 - 100) * 1.5);
});

test("each type keeps its own resize rule", () => {
  const mixed: BoardNode[] = [
    box("image", 0, 0, { type: "image", assetId: "a".repeat(64), width: 200, height: 100 }),
    box("text", 300, 0, { type: "text", label: "Words", width: 200, height: 40 }),
    box("link", 0, 200, { type: "link", label: "https://example.com", width: 200, height: 68 }),
    box("code", 300, 200, { type: "code", label: "", width: 300, height: 160 }),
  ];
  const all = new Set(mixed.map(node => node.id));
  const whole = groupBox(mixed, all)!;
  const placed = scaleMembers(mixed, all, whole, { x: whole.width, y: whole.height }, "se", node => node.height + 11);
  const image = placed.get("image")!;
  assert.ok(Math.abs(image.width / image.height - 2) < 1e-9, "aspect stays locked");
  assert.equal(image.width, 400);
  assert.equal(placed.get("text")!.width, 400);
  assert.equal(placed.get("text")!.height, 51, "a text box measures its own height");
  const small = scaleMembers(mixed, all, whole, { x: -5000, y: -5000 }, "se");
  assert.ok(small.get("link")!.width >= 160 && small.get("code")!.height >= 120, "minimums hold");
});

test("a framed image keeps its painted corner on the scaled point", () => {
  const photo = box("photo", 50, 50, { type: "image", assetId: "a".repeat(64), width: 200, height: 100, framed: true });
  const one = new Set(["photo"]);
  const whole = groupBox([photo], one)!;
  const placed = scaleMembers([photo], one, whole, { x: whole.width, y: whole.height }, "se").get("photo")!;
  const painted = bounds({ ...photo, ...placed });
  assert.ok(Math.abs(painted.x - whole.x) < 1e-9 && Math.abs(painted.y - whole.y) < 1e-9);
  assert.ok(Math.abs(painted.width - 2 * whole.width) < 1e-6);
});

const apply = (before: Board, edits: Edit[]) => applyBatch(before, { baseRevision: before.revision, edits });

function board(list: BoardNode[], edges: Board["edges"] = []): Board {
  return { ...createBoard("Group"), nodes: list, edges };
}

test("a scaled group is one undo step and keeps membership, order and connectors", () => {
  const start = board([box("a", 100, 100), box("b", 300, 200), box("c", 600, 100, { groupId: undefined })],
    [{ id: "e", label: "", from: "a", fromSide: "right", to: "c", toSide: "left", route: "straight" }]);
  const edits = scaleEdits(start, scaleMembers(start.nodes, ids, frame, { x: 300, y: 160 }, "se"));
  assert.equal(edits.length, 2);
  const result = apply(start, edits);
  assert.deepEqual(result.nodes.map(node => node.id), ["a", "b", "c"]);
  assert.deepEqual(result.nodes.map(node => node.groupId), ["g", "g", undefined]);
  assert.equal(result.nodes[2].x, 600, "outsiders stay put");
  assert.deepEqual(result.edges, start.edges, "attached ends still name their nodes");
  const [from] = edgeEnds(result.edges[0], new Map(result.nodes.map(node => [node.id, node])));
  assert.deepEqual(from, { x: 300, y: 160 }, "the connector follows the scaled member's edge");
  assert.deepEqual(JSON.parse(JSON.stringify(undoBatch(result, start).nodes)), JSON.parse(JSON.stringify(start.nodes)));
});

test("no change adds no edits", () => {
  assert.deepEqual(scaleEdits(board(nodes), scaleMembers(nodes, ids, frame, { x: 0, y: 0 }, "se")), []);
});

test("section ownership follows the moving roots, and sections that scale together keep their contents", () => {
  const outer: BoardNode = { id: "outer", type: "section", label: "Outer", x: 0, y: 0, width: 1000, height: 600 };
  const inner = box("inner", 50, 50, { type: "section", width: 300, height: 200, groupId: "g", parentId: "outer" });
  const child = box("child", 80, 100, { width: 100, height: 60, groupId: undefined, parentId: "inner" });
  const mate = box("mate", 400, 50, { parentId: "outer" });
  const start = board([outer, inner, child, mate]);
  const selection = new Set(["inner", "mate"]);
  const scaleSet = movingNodes(start, selection);
  assert.deepEqual([...scaleSet].sort(), ["child", "inner", "mate"], "a section brings its contents");
  const whole = groupBox(start.nodes, scaleSet)!;
  const grown = apply(start, scaleEdits(start, scaleMembers(start.nodes, scaleSet, whole, { x: 200, y: 100 }, "se")));
  const byId = new Map(grown.nodes.map(node => [node.id, node]));
  assert.equal(byId.get("child")!.parentId, "inner", "contents keep their section");
  assert.equal(byId.get("inner")!.parentId, "outer");
  assert.ok(byId.get("child")!.x > 80 && byId.get("child")!.width > 100, "contents scale with their section");
  // Pushed out of the outer section, the roots leave it; the child still follows its own parent.
  const out = apply(start, scaleEdits(start, scaleMembers(start.nodes, scaleSet, whole, { x: 3000, y: 3000 }, "se")));
  assert.equal(out.nodes.find(node => node.id === "inner")!.parentId, undefined);
  assert.equal(out.nodes.find(node => node.id === "child")!.parentId, "inner");
});

test("scaling a set visits every member once, even when a section and its contents are both selected", () => {
  const section = box("s", 0, 0, { type: "section", width: 400, height: 300 });
  const inside = box("i", 50, 50, { parentId: "s" });
  const start = board([section, inside]);
  const set = movingNodes(start, new Set(["s", "i"]));
  assert.equal(set.size, 2);
  const placed = scaleMembers(start.nodes, set, groupBox(start.nodes, set)!, { x: 400, y: 300 }, "se");
  assert.equal(placed.get("i")!.x, 100, "scaled once, not twice");
});

test("drilling in is transient and group commands keep acting on the whole group", () => {
  const list = [box("a", 0, 0), box("b", 200, 0), box("c", 400, 0, { groupId: undefined })];
  const drill = { group: "g", member: "a" };
  assert.equal(activeDrill(list, new Set(["a"]), drill), drill);
  assert.equal(activeDrill(list, new Set(["a", "b"]), drill), undefined, "both selected is the whole group");
  assert.equal(activeDrill(list, new Set(["b"]), drill), undefined, "a different member is not the drill");
  assert.equal(activeDrill(list.map(node => node.id === "a" ? { ...node, groupId: undefined } : node), new Set(["a"]), drill),
    undefined, "ungrouping ends it");
  assert.deepEqual([...groupScope(list, new Set(["a"]), drill)].sort(), ["a", "b"]);
  assert.deepEqual(ungroupEdits(list, groupScope(list, new Set(["a"]), drill)).map(edit => "id" in edit && edit.id), ["a", "b"]);
  assert.deepEqual([...groupScope(list, new Set(["a"]))], ["a"], "without a drill nothing widens");
  assert.equal(selectedGroup(list, withGroups(list, new Set(["a"]))), "g");
  assert.equal(selectedGroup(list, new Set(["a"])), undefined);
  assert.equal(selectedGroup(list, new Set(["a", "b", "c"])), undefined);
});

test("moving or resizing one member leaves the rest and its membership alone", () => {
  const start = board([box("a", 100, 100), box("b", 300, 200)]);
  const next = resized(start.nodes[0], { x: 40, y: 20 }, "se");
  const result = apply(start, [{ type: "updateNode", id: "a", patch: next }, { type: "move", id: "a", x: 130, y: 100 }]);
  assert.equal(result.nodes[0].groupId, "g");
  assert.deepEqual(result.nodes[1], start.nodes[1]);
  assert.equal(result.nodes[0].width, 140);
});

test("a shape in a scaled group keeps the room its label needs", () => {
  const node: BoardNode = { id: "a", type: "box", x: 0, y: 0, width: 200, height: 200, label: "Long" };
  const placed = scaleMembers([node], new Set(["a"]), { x: 0, y: 0, width: 200, height: 200 }, { x: -100, y: -100 }, "se", undefined,
    shape => shape.height < 150 ? { width: shape.width, height: 150 } : undefined);
  assert.deepEqual(placed.get("a"), { x: 0, y: 0, width: 100, height: 150 });
});

const sign = (corner: typeof corners[number]) => ({ x: corner.endsWith("w") ? -1 : 1, y: corner.startsWith("n") ? -1 : 1 });
/** The corner across from the handle. */
const opposite = (box: { x: number; y: number; width: number; height: number }, corner: typeof corners[number]) =>
  [corner.endsWith("w") ? box.x + box.width : box.x, corner.startsWith("n") ? box.y + box.height : box.y];

test("shrinking stops for the whole selection when its first item reaches its minimum", () => {
  const four = [[0, 0], [200, 0], [400, 0], [600, 300]].map(([x, y], i) => box("n" + i, x, y, { width: 160, height: 90, groupId: undefined }));
  const all = new Set(four.map(node => node.id)), whole = groupBox(four, all)!;
  for (const corner of corners) {
    const placed = scaleMembers(four, all, whole, { x: -0.74 * 760 * sign(corner).x, y: -0.74 * 390 * sign(corner).y }, corner);
    const after = four.map(node => ({ ...node, ...placed.get(node.id) }));
    for (const node of after) assert.ok(Math.abs(node.width - 64) < 1e-9 && Math.abs(node.height - 44) < 1e-9, corner);
    opposite(groupBox(after, all)!, corner).forEach((value, i) => assert.ok(Math.abs(value - opposite(whole, corner)[i]) < 1e-9, corner));
    // Gaps of 40 keep the proportion of the boxes, 64 / 160.
    assert.ok(Math.abs(after[1].x - after[0].x - 64 - 16) < 1e-9 && Math.abs(after[2].x - after[1].x - 64 - 16) < 1e-9, corner);
  }
});

test("no handle moves the opposite corner or makes items overlap, whatever is selected", () => {
  // Text wraps at 7 units a letter, and a shape needs room for its label.
  const lines = (node: BoardNode, inset: number) => Math.ceil(node.label.length * 7 / (node.width - inset)) * 24;
  const height = (node: BoardNode) => lines(node, 16) + 8;
  const room = (node: BoardNode) => node.type === "box" && lines(node, 22) + 14 > node.height
    ? { width: node.width, height: lines(node, 22) + 14 } : undefined;
  const text = box("text", 0, 0, { type: "text", label: "A heading that wraps when it gets narrow", width: 320, height: 32 });
  const base = [text, box("under", 0, 50, { width: 160, height: 90, label: "Some words here" }), box("beside", 200, 50, { width: 160, height: 90 }),
    box("icon", 380, 60, { type: "note", label: "", view: "icon", width: 44, height: 44 }), box("low", 440, 60, { width: 120, height: 200 }),
    box("end", 40, 230, { type: "text", label: "Last line of text", width: 180, height: 32 })];
  const photo = box("photo", 600, 0, { type: "image", assetId: "a".repeat(64), width: 200, height: 100, framed: true });
  const overlap = (a: BoardNode, b: BoardNode) => {
    const p = bounds(a), q = bounds(b), slack = 1e-6;
    return p.x + p.width > q.x + slack && q.x + q.width > p.x + slack && p.y + p.height > q.y + slack && q.y + q.height > p.y + slack;
  };
  for (const list of [base, [...base, photo]]) {
    const all = new Set(list.map(node => node.id)), whole = groupBox(list, all)!;
    for (const corner of corners) for (const x of [-0.9, -0.6, -0.3, 0, 0.4]) for (const y of [-0.9, -0.5, -0.1, 0, 0.4]) {
      const placed = scaleMembers(list, all, whole, { x: x * whole.width * sign(corner).x, y: y * whole.height * sign(corner).y }, corner, height, room);
      const after = list.map(node => ({ ...node, ...placed.get(node.id) })), at = `${list.length} ${corner} ${x} ${y}`;
      opposite(groupBox(after, all)!, corner).forEach((value, i) => assert.ok(Math.abs(value - opposite(whole, corner)[i]) < 1e-6, at));
      after.forEach((a, i) => after.slice(i + 1).forEach((b, j) => {
        if (!overlap(list[i], list[i + 1 + j])) assert.ok(!overlap(a, b), `${at}: ${a.id} meets ${b.id}`);
      }));
    }
  }
});

test("the free ends of a selected line, and of lines in a scaled section, scale with the rest in one batch", () => {
  const start = board([box("s", 0, 0, { type: "section", width: 400, height: 300 }), box("b", 500, 0, { width: 300, height: 300 })], [
    { id: "inside", label: "", from: { x: 40, y: 30 }, to: { x: 200, y: 150 }, route: "straight" },
    { id: "picked", label: "", from: "b", fromSide: "bottom", to: { x: 500, y: 400 }, route: "straight" },
    { id: "other", label: "", from: { x: 420, y: 0 }, to: { x: 450, y: 20 }, route: "straight" },
  ]);
  const set = new Set(["s", "b", "picked"]), whole = groupBox(start.nodes, set)!;
  const { placed, ends } = scaleGroup(start, set, whole, { x: -400, y: -150 }, "se");
  const result = apply(start, scaleEdits(start, placed, ends));
  assert.deepEqual(result.edges.map(edge => [edge.from, edge.to]), [
    [{ x: 20, y: 15 }, { x: 100, y: 75 }], ["b", { x: 250, y: 200 }], [{ x: 420, y: 0 }, { x: 450, y: 20 }],
  ]);
  assert.deepEqual(undoBatch(result, start).edges, start.edges);
});
