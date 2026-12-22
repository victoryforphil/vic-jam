import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { start } from "./runtime.ts";
import { rehearsal } from "./agent-example.ts";
import { applyBatch } from "../../app/src/board/model.ts";
import { newOwnerToken } from "../../app/src/board/cloud.ts";

test("scoped agent RFC round trip with durable replay and human conflicts", { timeout: 60_000 }, async t => {
  await mkdir(".wrangler", { recursive: true });
  const dir = await mkdtemp(resolve(".wrangler", "agent-"));
  let server = await start(dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const { client, owner, viewer, board, request, incoming, batch, preview, result } = await rehearsal(server.url);
  const id = board.id;

  await t.test("section graph, connected label, stable IDs and authorized review link", async () => {
    assert.equal(incoming.length, 1);
    assert.equal(incoming[0].from, "gateway");
    assert.equal(incoming[0].label, "POST");
    assert.equal(preview.preview, true);
    assert.equal(result.preview, false);
    assert.deepEqual(preview.graph, result.graph);
    assert.deepEqual(result.createdIds, ["checks", "validation"]);
    assert.equal(result.revision, board.revision + 1); // preview did not persist
    const saved = await client.view(id, viewer);
    assert.equal(saved.nodes.filter(node => node.id === "checks").length, 1);
    assert.equal(saved.edges.find(edge => edge.id === "validation")?.label, "checks");
    assert.deepEqual(saved.edges.find(edge => edge.id === "request"), board.edges.find(edge => edge.id === "request"));
    const thread = result.graph.edges.find((edge: { id: string }) => edge.id === "request");
    assert.equal(thread.route, "yarn");
    assert.equal(thread.color, "#2f6fb3");
    assert.deepEqual(thread.fromPin, { x: 1, y: 0.5 });
    assert.deepEqual(thread.toPin, { x: 0, y: 0.5 });
    assert.deepEqual(saved.nodes.find(node => node.id === "reference"), board.nodes.find(node => node.id === "reference"));
    const reference = result.graph.nodes.find((node: { id: string }) => node.id === "reference");
    assert.equal(reference.type, "link");
    assert.equal(reference.label, "");
    assert.equal(reference.preview, undefined);
    assert.ok(!JSON.stringify(result.graph).includes("https://example.org/rfc"));
    const review = new URL(result.reviewUrl);
    assert.equal(review.origin, server.url);
    assert.equal(review.hash, "#view=" + id + "." + viewer);
  });

  await t.test("viewer and wrong grants cannot mutate or read attribution", async () => {
    assert.equal((await request("/graph", viewer)).status, 200);
    assert.equal((await request("/agent", viewer, { ...batch, preview: false })).status, 403);
    assert.equal((await request("/agent", viewer, batch)).status, 403);
    assert.equal((await request("/agent", viewer)).status, 403);
    assert.equal((await request("/graph?section=missing", newOwnerToken())).status, 403);
    assert.equal((await request("/graph?section=missing", owner)).status, 404);
    assert.equal((await request("/graph?section=worker", owner)).status, 404);
  });

  await t.test("section deletion previews preserve both UI choices without deleting the stored board", async () => {
    const base = { ...batch, baseRevision: result.revision, preview: true };
    for (const withContents of [false, true]) {
      const deleted = await request("/agent", owner, { ...base, requestId: "delete-" + withContents,
        edits: [{ type: "delete", id: "inner", withContents }] });
      assert.equal(deleted.status, 200);
      const graph = deleted.data.graph;
      assert.ok(!graph.nodes.some((node: { id: string }) => node.id === "inner"));
      const worker = graph.nodes.find((node: { id: string }) => node.id === "worker");
      if (withContents) {
        assert.equal(worker, undefined);
        assert.ok(!graph.edges.some((edge: { id: string }) => ["request", "validation"].includes(edge.id)));
      } else {
        assert.equal(worker.parentId, "outer");
        assert.ok(graph.edges.some((edge: { id: string }) => edge.id === "request"));
      }
    }
    const malformed = await request("/agent", owner, { ...base, requestId: "delete-invalid",
      edits: [{ type: "delete", id: "inner", withContents: "yes" }] });
    assert.equal(malformed.status, 400);
    assert.equal((await client.read(id, owner)).nodes.find(node => node.id === "worker")?.parentId, "inner");
  });

  await t.test("lost response retry returns original acknowledgment even after a human edit", async () => {
    // Drop the retry's entire response body, then retry exactly as a disconnected client would.
    const dropped = await fetch(server.url + "/api/boards/" + id + "/agent", {
      method: "POST", headers: { Authorization: "Bearer " + owner, "Content-Type": "application/json" },
      body: JSON.stringify({ ...batch, preview: false }),
    });
    await dropped.body?.cancel();
    const saved = await client.read(id, owner);
    const human = applyBatch(saved, { baseRevision: saved.revision, edits: [{ type: "label", id: "worker", label: "Human change" }] });
    await client.save(human, owner, saved.revision, "human-change");
    const retry = await request("/agent", owner, { ...batch, preview: false });
    assert.equal(retry.status, 200);
    assert.equal(retry.data.replayed, true);
    assert.deepEqual(retry.data.graph, result.graph);
    assert.equal(retry.data.revision, result.revision);
    const latest = await client.read(id, owner);
    assert.deepEqual(latest, human);
    assert.equal(latest.nodes.filter(node => node.id === "checks").length, 1);
    const reused = await request("/agent", owner, { ...batch, preview: false, actor: "different actor" });
    assert.equal(reused.status, 409);
    assert.match(reused.data.error, /Request ID/);
  });

  await t.test("stale edits and stale previews preserve human changes", async () => {
    for (const preview of [true, false]) {
      const stale = await request("/agent", owner, { ...batch, preview, requestId: "stale-" + preview });
      assert.equal(stale.status, 409);
      assert.equal(stale.data.revision, result.revision + 1);
      assert.match(stale.data.error, /reconcile human changes/);
    }
    assert.equal((await client.read(id, owner)).nodes.find(node => node.id === "worker")?.label, "Human change");
  });

  await t.test("invalid and pending fields reject atomically, without stripping content", async () => {
    const saved = await client.read(id, owner);
    const base = { ...batch, baseRevision: saved.revision, requestId: "invalid", preview: false };
    const invalids = [
      { ...base, edits: [{ type: "move", id: "worker", x: 700, y: 50 }, { type: "connect", edge: { id: "bad", from: "worker", to: "absent", fromSide: "right", toSide: "left", route: "straight", label: "bad" } }] },
      { ...base, edits: [{ type: "notes", id: "inner", notes: "pending" }] },
      { ...base, edits: [{ type: "create", node: { ...saved.nodes[1], id: "yarn", type: "yarn" } }] },
      { ...base, edits: [{ type: "create", node: { ...saved.nodes[1], id: "link", type: "link", url: "https://example.org" } }] },
      { ...base, edits: [{ type: "updateNode", id: "worker", patch: { notes: "pending" } }] },
      { ...base, edits: [{ type: "label", id: "worker", label: "new", ignored: true }] },
      { ...base, edits: [{ type: "updateNode", id: "worker", patch: { id: "replacement" } }] },
      { ...base, preview: undefined },
      { ...base, edits: [] },
    ];
    for (const invalid of invalids) {
      const response = await request("/agent", owner, invalid);
      assert.equal(response.status, 400, response.data.error);
      assert.ok(response.data.error);
    }
    assert.deepEqual(await client.read(id, owner), saved);
    const audit = await request("/agent", owner);
    assert.equal(audit.status, 200);
    assert.deepEqual(audit.data.records, [{ boardId: id, revision: result.revision, requestId: batch.requestId, actor: batch.actor, createdIds: result.createdIds }]);
  });

  await t.test("section notes survive unrelated agent edits, accept exact patches and reject stale or invalid writes", async () => {
    const originalNotes = "# Human notes\r\n\r\n| Check | State |\r\n| :--- | ---: |\r\n| RFC | pending |  \r\n";
    const saved = await client.read(id, owner);
    const withNotes = applyBatch(saved, { baseRevision: saved.revision, edits: [
      { type: "updateNode", id: "inner", patch: { notes: originalNotes } },
    ] });
    await client.save(withNotes, owner, saved.revision, "human-notes-initial");
    const unrelated = await request("/agent", owner, {
      ...batch, baseRevision: withNotes.revision, requestId: "notes-unrelated", preview: false,
      edits: [{ type: "move", id: "gateway", x: -45, y: 140 }],
    });
    assert.equal(unrelated.status, 200);
    const preserved = await client.read(id, owner);
    assert.equal(preserved.revision, withNotes.revision + 1);
    assert.equal(preserved.nodes.find(node => node.id === "inner")?.notes, originalNotes);
    assert.equal((await client.view(id, viewer)).nodes.find(node => node.id === "inner")?.notes, originalNotes);

    const agentNotes = "# Agent notes\r\n\r\n- [x] reviewed  \r\n\r\nKeep exact CRLF.\r\n";
    const proposal = {
      ...batch, baseRevision: preserved.revision, requestId: "notes-patch", preview: true,
      edits: [{ type: "updateNode", id: "inner", patch: { notes: agentNotes } }],
    };
    const preview = await request("/agent", owner, proposal);
    assert.equal(preview.status, 200);
    assert.deepEqual(await client.read(id, owner), preserved);
    assert.equal(preview.data.graph.nodes.find((node: { id: string }) => node.id === "inner").notes, undefined);
    const committed = await request("/agent", owner, { ...proposal, preview: false });
    assert.equal(committed.status, 200);
    const patched = await client.read(id, owner);
    assert.equal(patched.revision, preserved.revision + 1);
    assert.equal(patched.nodes.find(node => node.id === "inner")?.notes, agentNotes);

    const humanNotes = "Human published after agent proposal.\r\nDo not overwrite.  \r\n";
    const human = applyBatch(patched, { baseRevision: patched.revision, edits: [
      { type: "updateNode", id: "inner", patch: { notes: humanNotes } },
    ] });
    await client.save(human, owner, patched.revision, "human-notes-newer");
    for (const preview of [true, false]) {
      const stale = await request("/agent", owner, {
        ...proposal, baseRevision: patched.revision, requestId: "notes-stale-" + preview, preview,
      });
      assert.equal(stale.status, 409);
      assert.equal(stale.data.revision, human.revision);
      assert.deepEqual(await client.read(id, owner), human);
    }

    for (const [index, notes] of [null, 17, { source: "not text" }].entries()) {
      const invalid = await request("/agent", owner, {
        ...batch, baseRevision: human.revision, requestId: "notes-invalid-" + index, preview: false,
        edits: [
          { type: "move", id: "gateway", x: 999, y: 999 },
          { type: "updateNode", id: "inner", patch: { notes } },
        ],
      });
      assert.equal(invalid.status, 400);
      assert.match(invalid.data.error, /notes/);
      assert.deepEqual(await client.read(id, owner), human);
    }
    const wrongTarget = await request("/agent", owner, {
      ...batch, baseRevision: human.revision, requestId: "notes-box", preview: false,
      edits: [{ type: "updateNode", id: "worker", patch: { notes: "Cannot attach notes to a box." } }],
    });
    assert.equal(wrongTarget.status, 400);
    assert.deepEqual(await client.read(id, owner), human);
  });

  await t.test("revocation blocks reads and writes using the revoked review grant", async () => {
    await client.revokeViewer(id, owner);
    assert.equal((await request("/graph", viewer)).status, 403);
    assert.equal((await request("/agent", owner, { ...batch, preview: false })).status, 403);
    await client.allowViewer(id, owner, viewer);
  });

  await t.test("restart retains attributed receipt and retry never duplicates", async () => {
    await server.stop();
    server = await start(dir);
    const response = await fetch(server.url + "/api/boards/" + id + "/agent", {
      method: "POST", headers: { Authorization: "Bearer " + owner, "Content-Type": "application/json" },
      body: JSON.stringify({ ...batch, preview: false }),
    });
    assert.equal(response.status, 200);
    const retry = await response.json() as { replayed: boolean; graph: unknown };
    assert.equal(retry.replayed, true);
    assert.deepEqual(retry.graph, result.graph);
    assert.equal((await server.client.read(id, owner)).nodes.find(node => node.id === "worker")?.label, "Human change");
  });
});
