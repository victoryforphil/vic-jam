import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createBoardFiles } from "../app/src/board/files.ts";
import { validateBoard } from "../app/src/board/model.ts";
import { start } from "../worker/test/runtime.ts";
import { remoteJson } from "./remote.mts";

const entry = fileURLToPath(new URL("vicjam.mts", import.meta.url));
const binary = process.env.VICJAM_TEST_BIN;

function invoke(args: string[], env: NodeJS.ProcessEnv = {}) {
  return new Promise<{ code: number | string | undefined; stderr: string; stdout: string }>(resolve => {
    execFile(binary ?? process.execPath, binary ? args : [entry, ...args], { env, timeout: 10_000 },
      (error, stdout, stderr) => resolve({ code: error ? error.code ?? undefined : 0, stderr, stdout }));
  });
}

async function success(args: string[], env?: NodeJS.ProcessEnv) {
  const result = await invoke(args, env);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

async function rejected(args: string[], code: number, env?: NodeJS.ProcessEnv) {
  const result = await invoke(args, env);
  assert.equal(result.code, code, result.stderr);
  assert.equal(result.stdout, "");
  return result.stderr;
}

const fixture = JSON.parse(await readFile(new URL("../app/test/graph-board.json", import.meta.url), "utf8"));

await test("portable inspect, edit, reopen and no-clobber", async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-local-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "source.vicjam.json");
  const output = join(dir, "edited.vicjam.json");
  const batch = join(dir, "batch.json");
  const source = validateBoard({ ...fixture, title: "Révision → 合図", nodes: [
    { ...fixture.nodes[0], notes: "# Notes\r\nKeep these spaces.  \r\n" }, ...fixture.nodes.slice(1),
    { id: "photo", type: "image", label: "Synthetic asset", assetId: "a".repeat(64), framed: true,
      x: 70, y: 200, width: 20, height: 15, parentId: "outer" },
  ], edges: [{ ...fixture.edges[0], route: "yarn", color: "#2f6fb3", fromPin: { x: 1, y: 0.5 } }] });
  const original = JSON.stringify(source);
  await writeFile(path, original);
  assert.deepEqual(await success(["inspect", path]), {
    formatVersion: 1, id: source.id, revision: 42, title: source.title, nodeCount: 5, edgeCount: 1, assetCount: 1,
  });
  assert.deepEqual(await success(["validate", path]), { valid: true, formatVersion: 1, id: source.id, revision: 42 });
  assert.deepEqual(await success(["read", path]), source);
  const move = { type: "move", id: "worker", x: 320, y: 160 };
  const edit = (out: string) => ["edit", path, "--batch", batch, "--out", out];
  await writeFile(batch, JSON.stringify({ baseRevision: 42, edits: [move] }));
  assert.equal((await success(edit(output))).revision, 43);
  const edited = await readFile(output);
  const files = createBoardFiles(validateBoard, { getItem: () => null, setItem() {} });
  const expected = { ...source, revision: 43, nodes: source.nodes.map(node =>
    node.id === move.id ? { ...node, x: move.x, y: move.y } : node) };
  assert.deepEqual(await files.open(new File([edited], "edited.vicjam.json")), expected);
  await rejected(edit(path), 3);
  await rejected(edit(output), 3);
  await rejected(edit(join(dir, "missing", "write.vicjam.json")), 3);
  await writeFile(batch, JSON.stringify({ baseRevision: 42, edits: [move, { type: "label", id: "missing", label: "Bad" }] }));
  const untouched = join(dir, "never.vicjam.json");
  await rejected(edit(untouched), 2);
  await assert.rejects(readFile(untouched), { code: "ENOENT" });
  await writeFile(batch, JSON.stringify({ baseRevision: 42, edits: [{ type: "unknown" }] }));
  await rejected(edit(output), 2);
  const invalid = join(dir, "invalid.vicjam.json");
  await writeFile(invalid, '{"formatVersion":2}');
  await rejected(["validate", invalid], 2);
  await writeFile(invalid, Uint8Array.of(0xff));
  await rejected(["validate", invalid], 2);
  assert.equal(await readFile(path, "utf8"), original);
  assert.deepEqual(await readFile(output), edited);
});

await test("CLI graph, preview, commit and replay against local Wrangler", { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "vicjam-remote-"));
  const assets = join(dir, "assets");
  await mkdir(assets);
  const server = await start(join(dir, "state"), true, assets);
  t.after(async () => {
    try {
      await server.stop();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  const owner = randomBytes(32).toString("hex");
  const viewer = randomBytes(32).toString("hex");
  const board = validateBoard(fixture);
  await server.client.create(board, owner);
  await server.client.allowViewer(board.id, owner, viewer);
  const ownerEnv = { VICJAM_BOARD_GRANT: owner, VICJAM_REVIEW_GRANT: viewer };
  const viewerEnv = { VICJAM_BOARD_GRANT: viewer };
  const endpoint = [board.id, "--origin", server.url];
  const graph = ["graph", ...endpoint];
  const batchPath = join(dir, "batch.json");
  const batch = { baseRevision: board.revision, requestId: "add-checks", actor: "CLI rehearsal", edits: [
    { type: "create", node: { id: "checks", type: "box", x: 321, y: 240, width: 120, height: 50, label: "Checks" } },
    { type: "connect", edge: { id: "validation", from: "worker", to: "checks", fromSide: "bottom", toSide: "top",
      route: "straight", label: "Validates" } },
  ] };
  await writeFile(batchPath, JSON.stringify(batch));
  const proposal = [...endpoint, "--batch", batchPath];
  const section = (await success([...graph, "--section", "inner"], viewerEnv)).graph;
  assert.equal(section.graphVersion, 1);
  assert.equal(section.section.id, "inner");
  assert.deepEqual(section.externalNodeIds, ["gateway", "outer"]);
  const preview = await success(["preview", ...proposal], ownerEnv);
  assert.equal(preview.preview, true);
  assert.equal((await success(graph, viewerEnv)).graph.revision, board.revision);
  await rejected(["commit", ...proposal], 4, { ...viewerEnv, VICJAM_REVIEW_GRANT: owner });
  const commit = await success(["commit", ...proposal], ownerEnv);
  assert.deepEqual(commit.createdIds, ["checks", "validation"]);
  assert.equal(commit.revision, board.revision + 1);
  assert.deepEqual(commit, { ...preview, preview: false });
  assert.equal(commit.reviewUrl, undefined);
  assert.ok(!JSON.stringify(commit).includes(viewer));
  assert.deepEqual(await success(["commit", ...proposal], ownerEnv), { ...commit, replayed: true });
  await writeFile(batchPath, JSON.stringify({ ...batch, requestId: "different-id" }));
  assert.match(await rejected(["commit", ...proposal], 5, ownerEnv), /current revision 43/);
  assert.deepEqual((await success(graph, ownerEnv)).graph, commit.graph);
  await server.client.revokeViewer(board.id, owner);
  await rejected(graph, 4, viewerEnv);
  await writeFile(batchPath, JSON.stringify(batch));
  await rejected(["commit", ...proposal], 4, ownerEnv);
});

await test("HTTPS auth separates Access and board credentials, refuses redirects and never echoes them", async t => {
  const origin = "https://jam.example.test";
  const id = "synthetic";
  const grant = randomBytes(32).toString("hex");
  const accessToken = `session.${randomBytes(32).toString("hex")}.jwt`;
  const env = { VICJAM_BOARD_GRANT: grant, VICJAM_ACCESS_ORIGIN: origin, VICJAM_ACCESS_TOKEN: accessToken };
  const fetch = t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, origin + "/api/boards/synthetic/graph");
    assert.equal(init.redirect, "manual");
    const headers = new Headers(init.headers);
    assert.ok(headers.get("Cf-Access-Token") === accessToken);
    assert.ok(headers.get("Authorization") === "Bearer " + grant);
    return new Response(null, { status: 307, headers: { Location: "https://other.example.test/" + accessToken } });
  });
  await assert.rejects(remoteJson("graph", id, "https://other.example.test", {}, env), /exact trusted HTTPS origin/);
  await assert.rejects(remoteJson("graph", id, origin, {}, env), error => {
    assert.ok(error instanceof Error && /HTTP 307/.test(error.message) && !error.message.includes(accessToken));
    return true;
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].error, undefined);
});
