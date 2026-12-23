import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { viewPatch } from "../../app/src/board/item-view.ts";
import { applyBatch, createBoard, validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

test("Worker keeps table cells exact, refuses malformed or oversized tables whole, and shows viewers the cells", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-table-"));
  const server = await start(dir).catch(async error => {
    await rm(dir, { recursive: true, force: true });
    throw error;
  });
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const { client, url } = server;
  const owner = newOwnerToken(), viewer = newOwnerToken();
  const cells = [["Name", "Notes"], ['quote "q"\ttab', "line 1\nline 2 <b>x</b>"], ["=1+1", "é 👋🏽"]];
  const board = validateBoard({ ...createBoard("Synthetic table"), nodes: [
    { id: "grid", type: "table", x: 20, y: 20, width: 440, height: 240, label: "", cells, header: true },
  ] });
  assert.deepEqual(await client.create(board, owner), board);
  await client.allowViewer(board.id, owner, viewer);
  assert.deepEqual((await client.view(board.id, viewer)).nodes[0].cells, cells);

  const next = applyBatch(board, { baseRevision: board.revision, edits: [
    { type: "updateNode", id: "grid", patch: { cells: [...cells, ["new", "row"]] } },
  ] });
  // A viewer's write is refused and changes nothing.
  await assert.rejects(client.save(next, viewer, board.revision, "viewer-cells"),
    error => error instanceof BoardServiceError && error.status === 403);
  assert.deepEqual((await client.read(board.id, owner)).nodes[0].cells, cells);

  const node = next.nodes[0];
  const put = (changed: unknown, requestId: string) => fetch(`${url}/api/boards/${board.id}`, { method: "PUT",
    headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
    body: JSON.stringify({ board: { ...next, nodes: [changed] }, baseRevision: board.revision, requestId }) });
  for (const [name, changed] of Object.entries({
    ragged: { ...node, cells: [["a", "b"], ["c"]] },
    number: { ...node, cells: [["a", 1]] },
    empty: { ...node, cells: [] },
    "too many rows": { ...node, cells: Array.from({ length: 201 }, () => ["x"]) },
    "too many columns": { ...node, cells: [Array(41).fill("x")] },
    "long cell": { ...node, cells: [["x".repeat(4097)]] },
    "over 256 KiB": { ...node, cells: Array.from({ length: 200 }, () => Array(40).fill("y".repeat(100))) },
    "filled": { ...node, fill: "#ffffff" },
    "bad header": { ...node, header: "yes" },
  })) assert.equal((await put(changed, "bad-" + name.replaceAll(" ", "-"))).status, 400, name);
  assert.deepEqual((await client.read(board.id, owner)).nodes[0].cells, cells);

  await client.save(next, owner, board.revision, "valid-cells");
  assert.deepEqual((await client.read(board.id, owner)).nodes[0].cells, next.nodes[0].cells);
  assert.deepEqual((await client.view(board.id, viewer)).nodes[0].cells, next.nodes[0].cells);

  // The Worker lays a Table out by the same rule, so the size it stores is the one the app shows.
  const saved = await client.read(board.id, owner), grid = saved.nodes[0];
  const shown = applyBatch(saved, { baseRevision: saved.revision, edits: [
    { type: "updateNode", id: "grid", patch: { ...viewPatch(grid, "table"), tableStyle: { look: "banded", align: ["left", "right"] }, clean: true } },
  ] });
  for (const [name, changed] of Object.entries({
    "unknown view": { ...shown.nodes[0], view: "chart" },
    "unknown look": { ...shown.nodes[0], tableStyle: { look: "neon" } },
    "stray style": { ...shown.nodes[0], tableStyle: { color: "red" } },
    "bad clean": { ...shown.nodes[0], clean: "yes" },
    "folded table": { ...shown.nodes[0], collapsed: 200 },
  })) {
    const answer = await fetch(`${url}/api/boards/${board.id}`, { method: "PUT",
      headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
      body: JSON.stringify({ board: { ...shown, nodes: [changed] }, baseRevision: saved.revision, requestId: "bad-" + name.replaceAll(" ", "-") }) });
    assert.equal(answer.status, 400, name);
  }
  await client.save(shown, owner, saved.revision, "table-view");
  assert.deepEqual((await client.read(board.id, owner)).nodes[0], shown.nodes[0]);
  assert.deepEqual((await client.view(board.id, viewer)).nodes[0], shown.nodes[0]);
});
