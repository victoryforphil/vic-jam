import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { applyBatch, createBoard, validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

test("Worker atomically validates shape paint and text, and makes them readable to viewers", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-paint-"));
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
  const board = validateBoard({ ...createBoard("Synthetic layout"), nodes: [
    { id: "box", type: "box", x: 10, y: 10, width: 120, height: 80, label: "Channel",
      appearance: { opacity: 80, background: "none", frame: "dashed", frameColor: "#8364bd", frameWidth: 4 } },
    { id: "text", type: "text", x: 80, y: 64, width: 154, height: 70, label: "Start\nFinish",
      runs: [{ text: "Start\n", marks: ["Bold"] }, { text: "Finish", typeface: "Bookish" }] },
  ] });
  assert.deepEqual(await client.create(board, owner), board);
  await client.allowViewer(board.id, owner, viewer);
  const next = applyBatch(board, { baseRevision: board.revision, edits: [
    { type: "updateNode", id: "box", patch: { appearance: { opacity: 0, frame: "none" } } },
    { type: "move", id: "text", x: 20, y: 120 },
  ] });
  await assert.rejects(client.save(next, viewer, board.revision, "viewer-paint"),
    error => error instanceof BoardServiceError && error.status === 403);
  const [box, text] = next.nodes;
  for (const nodes of [
    [{ ...box, appearance: { frameWidth: 17 } }, text],
    [{ ...box, appearance: { frameColor: "currentColor" } }, text],
    [box, { ...text, label: "", runs: undefined }],
    [box, { ...text, fill: "#ffffff" }],
    [box, { ...text, appearance: { opacity: 200 } }],
  ]) {
    const response = await fetch(`${url}/api/boards/${board.id}`, { method: "PUT",
      headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
      body: JSON.stringify({ board: { ...next, nodes }, baseRevision: board.revision, requestId: "invalid-layout" }) });
    assert.equal(response.status, 400);
  }
  assert.deepEqual(await client.view(board.id, viewer), board);
  await client.save(next, owner, board.revision, "valid-layout");
  assert.deepEqual(await client.read(board.id, owner), next);
  assert.deepEqual(await client.view(board.id, viewer), next);
});
