import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { start } from "./runtime.ts";
import { boardService, BoardServiceError, newOwnerToken } from "../../app/src/board/cloud.ts";
import { parseReview, sectionLink, sharing } from "../../app/src/board/sharing.ts";
import { imageId } from "../../app/src/board/image-data.ts";
import { applyBatch, createBoard, type Board, type Edit, validateBoard } from "../../app/src/board/model.ts";
import { moveEdits, sectionBounds, subtree } from "../../app/src/board/sections.ts";
import { layerOrder } from "../../app/src/board/layers.ts";


function status(code: number) {
  return (error: unknown) => error instanceof BoardServiceError && error.status === code;
}

test("local Worker and SQLite Durable Objects", { timeout: 60_000 }, async t => {
  await mkdir(".wrangler", { recursive: true });
  const dir = await mkdtemp(resolve(".wrangler", "test-"));
  const owner = newOwnerToken();
  const stranger = newOwnerToken();
  const original = createBoard("Request flow");
  const next = applyBatch(original, { baseRevision: 0, edits: [
    { type: "create", node: { id: "gateway", type: "box", x: 0, y: 0, width: 120, height: 80, label: "Gateway" } },
  ] });
  let server = await start(dir, false);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });

  await t.test("creation defaults to denied without Access", async () => {
    await assert.rejects(server.client.create(original, owner), status(403));
    assert.equal((await fetch(server.url + "/api/desktop-session")).status, 403);
    await server.stop();
    server = await start(dir);
  });

  const { url, client } = server;
  const endpoint = url + "/api/boards/" + original.id;
  const headers = { Authorization: "Bearer " + owner, "Content-Type": "application/json" };

  await t.test("serves the app and keeps API requests out of the SPA fallback", async () => {
    assert.match(await (await fetch(url)).text(), /<script[^>]*src=/);
    assert.equal((await fetch(url + "/api/missing")).status, 404);
    assert.equal((await fetch(url + "/api/desktop-session")).status, 204);
    assert.equal((await fetch(endpoint)).status, 401);
  });

  await t.test("allows local web and native origins, rejects other origins and insecure endpoints", async () => {
    for (const origin of ["http://127.0.0.1:1420", "tauri://localhost", "http://tauri.localhost"]) {
      const preflight = await fetch(endpoint, { method: "OPTIONS", headers: { Origin: origin } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    }
    const denied = await fetch(endpoint, { headers: { ...headers, Origin: "https://example.org" } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
    assert.throws(() => boardService("http://example.org"), /HTTPS/);
  });

  await t.test("keeps yarn color and pins for owners and reviewers, and rejects malformed ones", async () => {
    const thread = { id: "thread", from: "photo", to: "note", fromSide: "right", toSide: "left", route: "yarn",
      color: "#2f6fb3", fromPin: { x: 0.25, y: 0.1 }, label: "Seen here" } as const;
    const board = applyBatch(createBoard("Case"), { baseRevision: 0, edits: [
      { type: "create", node: { id: "photo", type: "box", x: 0, y: 0, width: 200, height: 100, label: "" } },
      { type: "create", node: { id: "note", type: "ellipse", x: 400, y: 0, width: 160, height: 120, label: "" } },
      { type: "connect", edge: thread },
    ] });
    const viewer = newOwnerToken();
    assert.deepEqual(await client.create(board, owner), board);
    await client.allowViewer(board.id, owner, viewer);
    assert.deepEqual((await client.view(board.id, viewer)).edges, [thread]);
    const put = (edge: object) => fetch(url + "/api/boards/" + board.id, { method: "PUT", headers,
      body: JSON.stringify({ board: { ...board, revision: 2, edges: [edge] }, baseRevision: 1, requestId: "bad-yarn" }) });
    for (const patch of [{ fromPin: { x: 2, y: 0 } }, { color: "url(#x)" }, { route: "bent" }, { swing: [1, 2] }]) {
      assert.equal((await put({ ...thread, ...patch })).status, 400);
    }
    assert.deepEqual((await client.read(board.id, owner)).edges, [thread]);
  });

  await t.test("keeps code source exactly, refuses viewer writes and rejects malformed or oversize code", async () => {
    const source = "const a = 1;\r\n\t// <script>👋🏽</script>  \n\n";
    const panel = { id: "panel", type: "code", x: 0, y: 0, width: 440, height: 280, label: "", source, language: "typescript" } as const;
    const board = applyBatch(createBoard("Code"), { baseRevision: 0, edits: [{ type: "create", node: panel }] });
    const viewer = newOwnerToken();
    assert.deepEqual(await client.create(board, owner), board);
    await client.allowViewer(board.id, owner, viewer);
    assert.deepEqual((await client.view(board.id, viewer)).nodes, [panel]);
    const changed = applyBatch(board, { baseRevision: 1, edits: [{ type: "updateNode", id: "panel", patch: { source: "gone" } }] });
    await assert.rejects(client.save(changed, viewer, 1, "viewer-code"), status(403));
    const put = (node: object) => fetch(url + "/api/boards/" + board.id, { method: "PUT", headers,
      body: JSON.stringify({ board: { ...board, revision: 2, nodes: [node] }, baseRevision: 1, requestId: "bad-code" }) });
    for (const patch of [{ language: "cobol" }, { source: 1 }, { fill: "#ffffff" }, { source: "x".repeat(128 * 1024) }]) {
      assert.equal((await put({ ...panel, ...patch })).status, 400);
    }
    assert.equal((await client.read(board.id, owner)).nodes[0].source, source);
  });

  await t.test("keeps known and unknown symbols for owners and reviewers, and rejects malformed ones", async () => {
    const node = (id: string, symbol: unknown, x: number) => ({ id, type: "symbol", symbol, x, y: 0, width: 64, height: 64, label: id });
    const board = validateBoard({ ...createBoard("Symbols"), nodes: [node("api", "server", 0), node("later", "quantum-link", 200)] });
    const viewer = newOwnerToken();
    assert.deepEqual(await client.create(board, owner), board);
    await client.allowViewer(board.id, owner, viewer);
    assert.deepEqual((await client.view(board.id, viewer)).nodes, board.nodes);
    for (const bad of [node("api", "<svg>", 0), node("api", undefined, 0), { ...node("api", "server", 0), type: "box" }]) {
      const response = await fetch(url + "/api/boards/" + board.id, { method: "PUT", headers,
        body: JSON.stringify({ board: { ...board, revision: 1, nodes: [bad] }, baseRevision: 0, requestId: "bad-symbol" }) });
      assert.equal(response.status, 400);
    }
    assert.deepEqual((await client.read(board.id, owner)).nodes, board.nodes);
  });

  await t.test("publishes the new sibling paint order without changing nodes or attached pins", async () => {
    const frame = { id: "frame", type: "section", x: 0, y: 0, width: 200, height: 200, label: "Layers" } as const;
    const front = { id: "front", type: "box", x: 30, y: 15, width: 50, height: 50, label: "Front", parentId: frame.id } as const;
    const back = { ...front, id: "back", x: 10, label: "Back" };
    const thread = { id: "thread", from: back.id, to: front.id, fromSide: "right", toSide: "top", route: "yarn",
      fromPin: { x: 0.25, y: 0.1 }, label: "Attached" } as const;
    const board = applyBatch(createBoard("Stack"), { baseRevision: 0, edits: [
      { type: "create", node: frame }, { type: "create", node: back }, { type: "create", node: front },
      { type: "connect", edge: thread },
    ] });
    const order = layerOrder(board.nodes, new Set([back.id]), "forward")!;
    const next = applyBatch(board, { baseRevision: board.revision, edits: [{ type: "reorderNodes", ids: order }] });
    const viewer = newOwnerToken();
    await client.create(board, owner);
    await client.allowViewer(board.id, owner, viewer);
    assert.deepEqual((await client.view(board.id, viewer)).nodes, [frame, back, front]);
    await client.save(next, owner, board.revision, "layer-order");
    const shared = await client.view(board.id, viewer);
    assert.deepEqual(shared.nodes, [frame, front, back]);
    assert.deepEqual(shared.edges, [thread]);
  });

  await t.test("isolates boards and rejects the wrong grant on every operation", async () => {
    assert.deepEqual(await client.create(original, owner), original);
    assert.deepEqual(await client.create(original, owner), original);
    await assert.rejects(client.create(original, stranger), status(403));
    await assert.rejects(client.read(original.id, stranger), status(403));
    await assert.rejects(client.save(next, stranger, 0, "denied"), status(403));
    const other = createBoard("Unrelated");
    await client.create(other, stranger);
    await assert.rejects(client.read(other.id, owner), status(403));
    const read = await fetch(endpoint, { headers });
    assert.equal(read.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await read.json(), { board: original });
  });

  const viewer = newOwnerToken();
  await t.test("review links are restricted by default, board-specific and read-only", async () => {
    const id = original.id;
    await assert.rejects(client.view(id, viewer), status(403));
    await assert.rejects(client.allowViewer(id, owner, owner), status(400));
    await assert.rejects(client.allowViewer(id, owner, "malformed"), status(400));
    await assert.rejects(client.view(id, "malformed"), status(401));
    await assert.rejects(client.allowViewer(id, stranger, viewer), status(403));
    await client.allowViewer(id, owner, viewer);
    const other = createBoard("Private");
    await client.create(other, stranger);
    await client.allowViewer(other.id, stranger, newOwnerToken());
    await assert.rejects(client.view(other.id, viewer), status(403));
    await assert.rejects(client.read(id, viewer), status(403));
    await assert.rejects(client.create(original, viewer), status(403));
    await assert.rejects(client.save(next, viewer, 0, "viewer-save"), status(403));
    await assert.rejects(client.allowViewer(id, viewer, stranger), status(403));
    await assert.rejects(client.revokeViewer(id, viewer), status(403));
    assert.deepEqual(await client.view(id, viewer), original);
    const denied = await fetch(endpoint + "/viewer", { headers });
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "Board access denied." });
  });

  await t.test("Share keeps secrets out of JSON, recovers a lost response and guards stale tabs", async () => {
    const draft = createBoard("Routing");
    draft.nodes.push({
      ...next.nodes[0], label: "Gateway\nPOST",
      runs: [{ text: "Gateway\n", marks: ["Bold"] }, { text: "POST", code: true, href: "https://example.org/" }],
    });
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    };
    const panel = sharing(draft.id, client, storage);
    assert.equal(await panel.active(), null);
    assert.equal(store.size, 0);
    const lost = sharing(draft.id, {
      ...client,
      async allowViewer(id, owner, viewer) {
        await client.allowViewer(id, owner, viewer);
        throw new Error("Lost response");
      },
    }, storage);
    await assert.rejects(lost.publish(draft, null), /Lost response/);
    const first = await panel.active();
    assert.ok(first);
    const link = new URL(first.url);
    assert.equal(link.origin, url);
    assert.equal(link.search, "");
    const grant = parseReview(link.hash);
    assert.ok(grant);
    assert.ok(!first.url.includes(JSON.parse([...store.values()][0]).owner));
    const reviewed = await client.view(grant.id, grant.token);
    assert.deepEqual(reviewed, draft);
    assert.ok(!/[a-f0-9]{64}/.test(JSON.stringify(reviewed)));
    const update = { ...draft, revision: 1, title: "Routing update" };
    const second = await panel.publish(update, first);
    assert.ok(second.url === first.url);
    assert.deepEqual(await client.view(grant.id, grant.token), update);
    await assert.rejects(panel.publish({ ...update, revision: 2 }, first), /link changed/);
    await panel.revoke();
    assert.equal(await panel.active(), null);
    const replacement = await panel.publish(update, null);
    assert.ok(replacement.url !== first.url);
    await assert.rejects(client.view(grant.id, grant.token), status(403));
    assert.equal(parseReview(link.hash + "&origin=https://invalid.example"), null);
    assert.equal(parseReview("#view=bad.token"), null);
  });

  await t.test("a section link survives rename, move and reparent, and never carries access of its own", async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    };
    const edit = (board: Board, ...edits: Edit[]) => applyBatch(board, { baseRevision: board.revision, edits });
    const frame = (id: string, x: number, width: number, parentId?: string) =>
      ({ id, type: "section" as const, label: id, x, y: 0, width, height: 400, parentId });
    const target = "Plan / 50% & up";
    let board = edit(createBoard("RFC"),
      { type: "create", node: frame("Processing", 0, 600) },
      { type: "create", node: frame("Archive", 700, 600) },
      { type: "create", node: { ...frame(target, 50, 300, "Processing"), y: 50, height: 200 } });
    const panel = sharing(board.id, client, storage);
    const published = await panel.publish(board, null);
    assert.deepEqual(published.sections, ["Processing", "Archive", target]);
    const before = JSON.stringify([...store]);
    const url = new URL(sectionLink(published.url, target));
    assert.equal(url.search, "");
    const grant = parseReview(url.hash);
    assert.ok(grant?.section);
    assert.deepEqual({ ...grant, section: undefined }, { ...parseReview(new URL(published.url).hash), section: undefined });
    assert.equal(grant.section, target);
    assert.equal(JSON.stringify([...store]), before);

    board = edit(board, { type: "label", id: target, label: "Validation" },
      ...moveEdits(board, subtree(board, target), { x: 700, y: 20 }));
    const moved = await panel.publish(board, published);
    assert.equal(moved.url, published.url);
    const seen = await client.view(grant.id, grant.token);
    assert.equal(seen.nodes.find(item => item.id === target)?.parentId, "Archive");
    assert.equal(seen.nodes.find(item => item.id === target)?.label, "Validation");
    assert.deepEqual(sectionBounds(seen, target), { x: 750, y: 70, width: 300, height: 200 });

    // A draft-only section is not linkable until its revision is published.
    board = edit(board, { type: "delete", id: target }, { type: "create", node: frame("Draft", 1400, 300) });
    assert.ok(!(await panel.active())!.sections.includes("Draft"));
    const updated = await panel.publish(board, moved);
    assert.deepEqual(updated.sections, ["Processing", "Archive", "Draft"]);
    assert.ok(!(await client.view(grant.id, grant.token)).nodes.some(item => item.id === target));

    // Denial precedes any target lookup and reads the same for live, deleted and invented sections.
    await panel.revoke();
    for (const id of ["Archive", target, "invented"]) {
      const revoked = parseReview(new URL(sectionLink(published.url, id)).hash)!;
      await assert.rejects(client.view(revoked.id, revoked.token), { message: "Board access denied.", status: 403 });
    }
    const replacement = await panel.publish(board, null);
    assert.notEqual(replacement.url, published.url);
    await assert.rejects(client.view(grant.id, grant.token), status(403));
    const base = new URL(published.url).hash;
    assert.equal(parseReview(base + "&at=")?.section, undefined);
    assert.equal(parseReview(base + "&at=%E0%A4")?.section, "%E0%A4");
    assert.equal(parseReview(base + "&at=a&at=b"), null);
  });

  await t.test("images are immutable, owner-written and visible only through the current review snapshot", async () => {
    const board = createBoard();
    const { id } = board;
    const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")]);
    const assetId = await imageId(await png.arrayBuffer());
    const node = { id: "photo", type: "image" as const, width: 60, height: 60, x: 0, y: 0, assetId, label: "" };
    const withImage = applyBatch(board, { baseRevision: 0, edits: [{ type: "create", node }] });
    await assert.rejects(client.create(withImage, owner), status(409));
    await client.create(board, owner);
    await client.allowViewer(id, owner, viewer);
    await assert.rejects(client.save(withImage, owner, 0, "missing"), status(409));
    await assert.rejects(client.uploadImage(id, viewer, assetId, png), status(403));
    await assert.rejects(client.uploadImage(id, owner, stranger, png), status(400));
    await assert.rejects(client.uploadImage(id, owner, assetId, new Blob(["broken"])), status(400));
    await assert.rejects(client.uploadImage(id, owner, assetId, new Blob([new Uint8Array(8 * 1024 * 1024 + 1)])), status(413));
    assert.equal((await client.uploadImage(id, owner, assetId, png)).status, 201);
    assert.equal((await client.uploadImage(id, owner, assetId, png)).status, 200);
    await assert.rejects(client.readImage(id, viewer, assetId), status(403));
    await assert.rejects(client.readImage(id, owner, stranger), status(404));
    await client.save(withImage, owner, 0, "publish");
    const path = `${url}/api/boards/${id}/images/${assetId}`;
    assert.equal((await fetch(path)).status, 401);
    const response = await fetch(path, { headers: { Authorization: `Bearer ${viewer}` } });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Content-Type"), "image/png");
    assert.deepEqual(await response.arrayBuffer(), await png.arrayBuffer());
    await client.revokeViewer(id, owner);
    await assert.rejects(client.readImage(id, viewer, assetId), status(403));
    await client.allowViewer(id, owner, stranger);
    await client.save({ ...board, revision: 2 }, owner, 1, "remove");
    await assert.rejects(client.readImage(id, stranger, assetId), status(403));
  });

  await t.test("section notes keep exact source, stay owner-written and reject concurrent edits", async () => {
    const source = "Title\r\n===\r\n\r\n* item  \r\n\r\n| a \\| b |\r\n| :-: |\r\n<script>alert(1)</script>";
    const node = { id: "validation", type: "section" as const, x: 0, y: 0, width: 400, height: 300, label: "Validation", notes: source };
    const board = applyBatch(createBoard("Notes"), { baseRevision: 0, edits: [{ type: "create", node }] });
    const write = (notes: string) => applyBatch(board, { baseRevision: 1, edits: [{ type: "updateNode", id: node.id, patch: { notes } }] });
    await client.create(board, owner);
    await client.allowViewer(board.id, owner, viewer);
    assert.equal((await client.view(board.id, viewer)).nodes[0].notes, source);
    await assert.rejects(client.save(write("Viewer"), viewer, 1, "viewer-notes"), status(403));
    const outcomes = await Promise.allSettled(["A", "B"].map(name => client.save(write(name), owner, 1, "notes-" + name)));
    const winner = outcomes.find(result => result.status === "fulfilled");
    const loser = outcomes.find(result => result.status === "rejected");
    assert.ok(winner && loser && status(409)(loser.reason));
    assert.deepEqual(await client.view(board.id, viewer), winner.value);
    await client.revokeViewer(board.id, owner);
    await assert.rejects(client.view(board.id, viewer), status(403));
  });

  await t.test("invalid, oversized and mismatched payloads preserve the saved revision", async () => {
    for (const board of [{ ...next, id: "wrong" }, { ...next, formatVersion: 55 }, { ...next, edges: [{}] }]) {
      const body = JSON.stringify({ board, baseRevision: 0, requestId: "bad" });
      assert.equal((await fetch(endpoint, { method: "PUT", headers, body })).status, 400);
    }
    await assert.rejects(client.save({ ...next, title: "x".repeat(1024 * 1024) }, owner, 0, "large"), status(413));
    assert.deepEqual(await client.read(original.id, owner), original);
  });

  await t.test("deduplicates retries and rejects reused IDs, stale revisions and rollback", async () => {
    assert.deepEqual(await client.save(next, owner, 0, "save-1"), next);
    assert.deepEqual(await client.save(next, owner, 0, "save-1"), next);
    await assert.rejects(client.save({ ...next, title: "overwrite" }, owner, 0, "save-1"), status(409));
    await assert.rejects(client.save(next, owner, 0, "late"), status(409));
    await assert.rejects(client.save(original, owner, 1, "rollback"), status(409));
    assert.deepEqual(await client.read(original.id, owner), next);
  });

  await t.test("a second client reopens after restart and can safely retry a lost acknowledgement", async () => {
    await server.stop();
    await assert.rejects(client.save(next, owner, 0, "save-1"), status(0));
    server = await start(dir);
    assert.deepEqual(await server.client.read(original.id, owner), next);
    assert.deepEqual(await server.client.save(next, owner, 0, "save-1"), next);
    await assert.rejects(server.client.read(original.id, stranger), status(403));
  });

  await t.test("refresh reads the latest save after restart, replacement and revocation deny old grants", async () => {
    const id = original.id;
    const second = newOwnerToken();
    assert.deepEqual(await server.client.view(id, viewer), next);
    await server.client.allowViewer(id, owner, second);
    await assert.rejects(server.client.view(id, viewer), status(403));
    assert.deepEqual(await server.client.view(id, second), next);
    await server.client.revokeViewer(id, owner);
    await server.client.revokeViewer(id, owner);
    await server.stop();
    server = await start(dir);
    await assert.rejects(server.client.view(id, second), status(403));
    assert.deepEqual(await server.client.read(id, owner), next);
  });

  await t.test("only one concurrent writer advances a given base revision", async () => {
    const outcomes = await Promise.allSettled(["A", "B"].map(title =>
      server.client.save({ ...next, title, revision: 2 }, owner, 1, title)));
    const winner = outcomes.find(result => result.status === "fulfilled");
    const loser = outcomes.find(result => result.status === "rejected");
    assert.ok(winner && loser && status(409)(loser.reason));
    assert.deepEqual(await server.client.save(next, owner, 0, "save-1"), next);
    assert.deepEqual(await server.client.read(original.id, owner), winner.value);
  });
});
