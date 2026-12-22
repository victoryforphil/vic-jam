import assert from "node:assert/strict";
import test from "node:test";
import { canvasPasteEdits, captureCanvasCopy, readCanvasCopy, rememberCanvasCopy } from "./canvas-clipboard.ts";
import { applyBatch, createBoard, undoBatch, validateBoard, type BoardEdge, type BoardNode } from "./model.ts";

function node(id: string, fields: Partial<BoardNode> = {}): BoardNode {
  return { id, label: id, type: "box", x: 10, y: 10, width: 30, height: 20, ...fields };
}

function edge(id: string, from: string, to: string, fields: Partial<BoardEdge> = {}): BoardEdge {
  return { id, label: id, from, to, fromSide: "right", toSide: "left", route: "bent", ...fields };
}

const notes = "# Local notes\r\n\r\n- [ ] Review this  \r\n";
const imageId = "a".repeat(64);
const board = validateBoard({
  ...createBoard("Synthetic", "board"),
  nodes: [
    node("front", { parentId: "inner", groupId: "old-group", fill: "#f2b456", label: "Styled",
      runs: [{ text: "Styled", marks: ["Bold"], typeface: "Technical", href: "https://example.com/" }] }),
    node("outer", { type: "section", width: 180, height: 140, x: 0, y: 0, notes }),
    node("inner", { type: "section", width: 120, height: 100, parentId: "outer" }),
    node("image", { type: "image", assetId: imageId, framed: true, parentId: "inner", groupId: "old-group", x: 80 }),
    node("outside", { x: 300, groupId: "old-group" }),
    node("unrelated", { x: 10, y: 80 }),
  ],
  edges: [
    edge("internal", "front", "image", { route: "yarn", color: "#445566", toPin: { x: 0.2, y: 0.3 }, marks: ["Bold"] }),
    edge("boundary", "image", "outside"),
    edge("incoming", "unrelated", "front"),
    edge("dangling", "front", "outside", { to: { x: 75, y: 60 }, toSide: undefined }),
    edge("external-free", "front", "outside", { to: { x: 500, y: 60 }, toSide: undefined }),
  ],
});

const apply = (base: typeof board, edits: ReturnType<typeof canvasPasteEdits>["edits"]) =>
  applyBatch(base, { baseRevision: base.revision, edits });

test("paste remaps nested sections, groups, stacking and internal connectors without adopting originals", () => {
  const copy = captureCanvasCopy(board, new Set(["outer"]))!;
  assert.deepEqual(copy.nodes.map(n => n.id), ["front", "outer", "inner", "image"]);
  assert.deepEqual(copy.edges.map(e => e.id), ["internal", "dangling"]);
  const { edits, ids } = canvasPasteEdits(copy, { x: copy.center.x + 12, y: copy.center.y + 34 });
  const pasted = apply(board, edits);
  const [front, outer, inner, image] = pasted.nodes.slice(board.nodes.length);
  const [wire, loose] = pasted.edges.slice(board.edges.length);
  assert.equal(front.parentId, inner.id);
  assert.equal(inner.parentId, outer.id);
  assert.equal(outer.parentId, undefined);
  assert.equal(outer.notes, notes);
  assert.equal(front.x, board.nodes[0].x + 12);
  assert.equal(image.y - front.y, board.nodes[3].y - board.nodes[0].y);
  assert.equal(front.fill, "#f2b456");
  assert.deepEqual(front.runs, board.nodes[0].runs);
  assert.equal(image.assetId, imageId);
  assert.equal(image.framed, true);
  assert.ok(front.groupId && front.groupId === image.groupId && front.groupId !== "old-group");
  assert.deepEqual(wire, { ...board.edges[0], id: wire.id, from: front.id, to: image.id });
  assert.deepEqual(loose.to, { x: 87, y: 94 });
  assert.deepEqual(ids, new Set([front.id, outer.id, inner.id, image.id, wire.id, loose.id]));
  assert.deepEqual(pasted.nodes.slice(0, board.nodes.length), board.nodes);
  assert.deepEqual(pasted.edges.slice(0, board.edges.length), board.edges);
  const repeat = canvasPasteEdits(copy, copy.center);
  assert.equal(repeat.ids.size, ids.size);
  assert.ok([...repeat.ids].every(id => !ids.has(id) && ![...board.nodes, ...board.edges].some(item => item.id === id)));
  const moved = applyBatch(pasted, { baseRevision: pasted.revision, edits: [{ type: "move", id: front.id, x: 23, y: 45 }] });
  assert.deepEqual(moved.nodes[0], board.nodes[0]);
});

test("selected groups expand, but a selected connector detaches every uncopied endpoint", () => {
  const group = captureCanvasCopy(board, new Set(["front"]))!;
  assert.deepEqual(group.nodes.map(n => n.id), ["front", "image", "outside"]);
  assert.ok(group.nodes.every(n => n.parentId === undefined));
  const copy = captureCanvasCopy(board, new Set(["outer", "boundary"]))!;
  const { edits } = canvasPasteEdits(copy, copy.center);
  const pasted = apply(board, edits);
  const boundary = pasted.edges.find(e => e.label === "boundary" && e.id !== "boundary")!;
  assert.equal(boundary.from, pasted.nodes.at(-1)!.id);
  assert.deepEqual(boundary.to, { x: 300, y: 20 });
  assert.equal(boundary.toSide, undefined);

  const connector = captureCanvasCopy(board, new Set(["internal"]))!;
  assert.deepEqual(connector.nodes, []);
  const { edges } = apply(board, canvasPasteEdits(connector, connector.center).edits);
  assert.deepEqual(edges.at(-1), { id: edges.at(-1)!.id, label: "internal", from: { x: 40, y: 20 },
    to: { x: 85.34, y: 15.559999999999999 }, route: "yarn", color: "#445566", marks: ["Bold"] });
});

test("one validated batch pastes all objects, and one undo and redo removes and restores their identities", () => {
  const copy = captureCanvasCopy(board, new Set(["outer"]))!;
  const { edits } = canvasPasteEdits(copy, { x: 104, y: 144 });
  const pasted = apply(board, edits);
  const undone = undoBatch(pasted, board);
  assert.deepEqual(undone, { ...board, revision: board.revision + 2 });
  const redone = apply(undone, edits);
  assert.deepEqual(redone, { ...pasted, revision: board.revision + 3 });
  assert.throws(() => apply(board, [...edits, { type: "connect", edge: edge("invalid", "missing", "front") }]), /missing endpoint/);
  assert.deepEqual(board.nodes.map(n => n.id), ["front", "outer", "inner", "image", "outside", "unrelated"]);
});

test("only the exact marker resolves, and protected sources are not retained on the same board", () => {
  const source = {
    ...board,
    nodes: [node("section", { type: "section", notion: { ref: "protected section ref" } }),
      node("card", { type: "link", label: "Notion page", notion: { ref: "protected card ref", mode: "full" } })],
    edges: [],
  };
  const copy = captureCanvasCopy(source, new Set(["section", "card"]))!;
  assert.deepEqual(readCanvasCopy(copy.text, board.id, copy), { copy });
  assert.match((readCanvasCopy(copy.text, board.id) as { error: string }).error, /unavailable/);
  rememberCanvasCopy(copy);
  assert.match((readCanvasCopy(copy.text + "{}", board.id, copy) as { error: string }).error, /unavailable/);
  assert.match((readCanvasCopy(copy.text, "another board", copy) as { skipped: string }).skipped, /Notion/);
  assert.equal(readCanvasCopy("https://example.com/", board.id, copy), undefined);
  assert.equal(readCanvasCopy("new external text", board.id, copy), undefined);
  assert.equal(copy.nodes[0].notion, undefined);
  assert.deepEqual(copy.nodes[1].notion, { mode: "full" });
  assert.equal(captureCanvasCopy(board, new Set(["missing"])), undefined);
});

test("cross-board paste keeps styled layout, groups, section anchors and only eligible internal edges", () => {
  const source = validateBoard({ ...board, nodes: [...board.nodes,
    node("member", { parentId: "inner", groupId: "old-group", x: 50, y: 35 }),
  ], edges: [...board.edges, edge("anchored", "inner", "member", { route: "yarn", fromPin: { x: 1, y: 0.25 } })] });
  const original = structuredClone(source);
  const copy = captureCanvasCopy(source, new Set(["outer", "boundary"]))!;
  rememberCanvasCopy(copy);
  const destination = createBoard("Destination", "destination");
  const transfer = readCanvasCopy(copy.text, destination.id)!;
  assert.ok("copy" in transfer);
  assert.match(transfer.skipped!, /images/);
  assert.match(transfer.skipped!, /section notes/);
  assert.match(transfer.skipped!, /label link targets/);
  assert.match(transfer.skipped!, /connectors/);
  const { edits } = canvasPasteEdits(transfer.copy, { x: 500, y: 600 });
  const pasted = apply(destination, edits);
  const [front, outer, inner, member] = pasted.nodes;
  const [loose, anchored] = pasted.edges;
  assert.deepEqual(pasted.nodes.map(node => node.label), ["Styled", "outer", "inner", "member"]);
  assert.equal(outer.notes, undefined);
  assert.equal(outer.parentId, undefined);
  assert.equal(inner.parentId, outer.id);
  assert.equal(front.parentId, inner.id);
  assert.equal(member.parentId, inner.id);
  assert.equal(front.groupId, member.groupId);
  assert.ok(front.groupId && front.groupId !== "old-group");
  assert.equal(front.fill, "#f2b456");
  assert.deepEqual(front.runs, [{ text: "Styled", marks: ["Bold"], typeface: "Technical" }]);
  assert.equal(member.x - front.x, 40);
  assert.equal(member.y - front.y, 25);
  assert.deepEqual(loose.to, { x: outer.x + 75, y: outer.y + 60 });
  assert.equal(anchored.from, inner.id);
  assert.equal(anchored.to, member.id);
  assert.equal(anchored.fromSide, "right");
  assert.deepEqual(anchored.fromPin, { x: 1, y: 0.25 });
  const sourceIds = new Set([...source.nodes, ...source.edges].map(item => item.id));
  assert.ok([...pasted.nodes, ...pasted.edges].every(item => !sourceIds.has(item.id)));
  assert.deepEqual(source, original);
  assert.deepEqual(undoBatch(pasted, destination), { ...destination, revision: 2 });
});

test("portable projection omits protected and board-only material even when linked text spans runs", () => {
  const fakeGrant = "ab".repeat(32);
  const visibleLink = "https://example.invalid/#view=synthetic." + fakeGrant;
  const source = {
    ...board,
    nodes: [
      node("section", { type: "section", notion: { ref: "synthetic sealed reference" } }),
      node("raw-grant", { parentId: "section", label: fakeGrant, runs: [
        { text: fakeGrant.slice(0, 20), marks: ["Bold"] }, { text: fakeGrant.slice(20) },
      ] }),
      node("raw-link", { parentId: "section", label: visibleLink }),
      node("edit-link", { parentId: "section", label: "/b/00000000-0000-4000-8000-000000000000" }),
      node("card", { type: "link", label: visibleLink, parentId: "section", preview: { title: "Synthetic preview" } }),
      node("drawing", { type: "drawing", drawingId: "source-only", parentId: "section" }),
    ],
    edges: [],
  };
  const copy = captureCanvasCopy(source, new Set(["section"]))!;
  rememberCanvasCopy(copy);
  const paste = readCanvasCopy(copy.text, "destination")!;
  assert.ok("copy" in paste);
  assert.deepEqual(paste.copy.nodes.map(node => node.label), ["section", "", "", ""]);
  assert.match(paste.skipped!, /linked Notion notes/);
  assert.match(paste.skipped!, /custom drawings/);
  const serialized = JSON.stringify(paste.copy);
  for (const value of ["synthetic sealed reference", fakeGrant, "example.invalid", "Synthetic preview", "source-only"]) {
    assert.equal(serialized.includes(value), false);
  }
});

test("rejects empty, oversized and invalid portable selections without creating paste edits", () => {
  const invalid = [
    [node("image", { type: "image", assetId: imageId })],
    Array.from({ length: 257 }, (_, i) => node(`n-${i}`)),
    [node("large", { label: "🟨".repeat(300_000) })],
    [node("far", { x: 1e100 })],
  ];
  const expected = [/nothing/i, /256 objects/, /1 MiB/, /geometry/];
  for (const [index, nodes] of invalid.entries()) {
    const copy = captureCanvasCopy({ ...board, nodes, edges: [] }, new Set(nodes.map(node => node.id)))!;
    rememberCanvasCopy(copy);
    const paste = readCanvasCopy(copy.text, "destination")!;
    assert.ok("error" in paste);
    assert.match(paste.error, expected[index]);
    assert.deepEqual(readCanvasCopy(copy.text, board.id, copy), { copy });
  }
});
