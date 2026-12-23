import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { noteViewPatch } from "../../app/src/board/board-note.ts";
import { newOwnerToken } from "../../app/src/board/cloud.ts";
import { applyBatch, createBoard, validateBoard } from "../../app/src/board/model.ts";
import { start } from "./runtime.ts";

test("Worker keeps a floating note exact through a view switch and a lost host, and refuses bad notes whole", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-notes-"));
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
  const notes = "# Synthetic\r\n\r\n<b>kept as text</b>  \r\n";
  const board = validateBoard({ ...createBoard("Synthetic notes"), nodes: [
    { id: "host", type: "box", x: 0, y: 0, width: 160, height: 90, label: "Host" },
    { id: "note", type: "note", x: 200, y: 0, width: 360, height: 300, label: "", view: "document", notes, pinnedTo: "host" },
  ] });
  assert.deepEqual(await client.create(board, owner), board);
  await client.allowViewer(board.id, owner, viewer);
  assert.deepEqual((await client.view(board.id, viewer)).nodes[1], board.nodes[1]);

  const next = applyBatch(board, { baseRevision: board.revision, edits: [
    { type: "updateNode", id: "note", patch: noteViewPatch(board.nodes[1], "icon")! }, { type: "delete", id: "host" },
  ] });
  const put = (note: object, requestId: string) => fetch(`${url}/api/boards/${board.id}`, { method: "PUT",
    headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
    body: JSON.stringify({ board: { ...next, nodes: [{ ...next.nodes[0], ...note }] }, baseRevision: board.revision, requestId }) });
  for (const [name, bad] of Object.entries({
    view: { view: "card" }, label: { label: "Second title" }, orphan: { pinnedTo: "host" }, self: { pinnedTo: "note" }, markup: { html: "<b>" },
  })) assert.equal((await put(bad, "bad-" + name)).status, 400, name);
  assert.deepEqual(await client.read(board.id, owner), board);

  await client.save(next, owner, board.revision, "valid-note");
  const [saved] = (await client.view(board.id, viewer)).nodes;
  assert.deepEqual([saved.notes, saved.view, saved.width, saved.document, saved.pinnedTo], [notes, "icon", 40, { width: 360, height: 300 }, undefined]);
});
