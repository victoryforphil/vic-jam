import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { createBoard, validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

test("Worker validates text structure and the Handwritten face atomically and shows them to viewers", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-structure-"));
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
  const text = { id: "note", type: "text", x: 10, y: 10, width: 220, height: 90, label: "Plan\nfirst\nsecond", typeface: "Handwritten",
    blocks: [{ line: 0, type: "heading", level: 1 }, { line: 1, type: "bullet", level: 0 }, { line: 2, type: "number", level: 0 }],
    appearance: { background: "solid", backgroundColor: "#8a96a8", backgroundAlpha: 18 } } as const;
  const board = validateBoard({ ...createBoard("Synthetic structure"), nodes: [text] });
  assert.deepEqual(await client.create(board, owner), board);
  await client.allowViewer(board.id, owner, viewer);
  assert.deepEqual(await client.view(board.id, viewer), board);
  await assert.rejects(client.save({ ...board, revision: 1 }, viewer, board.revision, "viewer-structure"),
    error => error instanceof BoardServiceError && error.status === 403);
  for (const node of [
    { ...text, blocks: [{ line: 5, type: "quote" }] },
    { ...text, blocks: [{ line: 0, type: "heading", level: 4 }] },
    { ...text, blocks: [{ line: 1, type: "quote" }, { line: 1, type: "quote" }] },
    { ...text, type: "box", blocks: [{ line: 0, type: "quote" }] },
    { ...text, typeface: "Comic" },
  ]) {
    const response = await fetch(`${url}/api/boards/${board.id}`, { method: "PUT",
      headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
      body: JSON.stringify({ board: { ...board, revision: 1, nodes: [node] }, baseRevision: board.revision, requestId: "invalid-structure" }) });
    assert.equal(response.status, 400);
  }
  assert.deepEqual(await client.read(board.id, owner), board);
});
