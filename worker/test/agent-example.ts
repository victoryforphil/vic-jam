import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { boardService, newOwnerToken } from "../../app/src/board/cloud.ts";
import { validateBoard } from "../../app/src/board/model.ts";

// Fixture only: no credentials from argv, environment or an existing browser profile.
export async function rehearsal(origin: string, id = "agent-rfc-21") {
  const url = new URL(origin);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("Rehearsal requires a loopback service.");
  const client = boardService(origin);
  const owner = newOwnerToken();
  const viewer = newOwnerToken();
  const fixture = JSON.parse(await readFile(new URL("../../app/test/graph-board.json", import.meta.url), "utf8"));
  const board = validateBoard({ ...fixture, id, nodes: [...fixture.nodes, {
    id: "reference", type: "link", parentId: "outer", x: -40, y: 260, width: 150, height: 80,
    label: "https://example.org/rfc", preview: { title: "Synthetic RFC", description: "Review context" },
  }], edges: fixture.edges.map((edge: object) => ({
    ...edge, route: "yarn", color: "#2f6fb3", fromPin: { x: 1, y: 0.5 }, toPin: { x: 0, y: 0.5 },
  })) });
  await client.create(board, owner);
  await client.allowViewer(id, owner, viewer);
  const endpoint = origin + "/api/boards/" + id;
  async function request(path: string, token: string, data?: object) {
    const response = await fetch(endpoint + path, {
      method: data ? "POST" : "GET", redirect: "error",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  const section = await request("/graph?section=inner", viewer);
  if (section.status !== 200) throw new Error("Could not read section.");
  // Follow an incident edge without fetching outside-node labels.
  const incoming = section.data.graph.edges.filter((edge: { to: string }) => edge.to === "worker");
  const batch = {
    baseRevision: section.data.graph.revision, requestId: "rfc-validation-21", actor: "RFC assistant (synthetic)",
    reviewToken: viewer, preview: true,
    edits: [
      { type: "updateNode", id: "outer", patch: { height: 470 } },
      { type: "updateNode", id: "inner", patch: { height: 340 } },
      { type: "create", node: { id: "checks", type: "box", parentId: "inner", x: 305, y: 320, width: 150, height: 70, label: "Validate RFC" } },
      { type: "connect", edge: { id: "validation", from: "worker", to: "checks", fromSide: "bottom", toSide: "top", route: "straight", label: "checks" } },
    ],
  };
  const preview = await request("/agent", owner, batch);
  if (preview.status !== 200) throw new Error("Preview rejected: " + preview.data.error);
  if ((await client.read(id, owner)).revision !== board.revision) throw new Error("Preview changed the saved board.");
  const commit = await request("/agent", owner, { ...batch, preview: false });
  if (commit.status !== 200) throw new Error("Commit rejected: " + commit.data.error);
  return { client, owner, viewer, board, request, incoming, batch, preview: preview.data, result: commit.data };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.env.VIC_JAM_AGENT_RESULT;
  if (!path) throw new Error("Set VIC_JAM_AGENT_RESULT to a private local result file before running.");
  const origin = process.env.VIC_JAM_LOCAL_ORIGIN ?? "http://127.0.0.1:8791";
  const result = await rehearsal(origin, "agent-rfc-" + crypto.randomUUID());
  await writeFile(path, JSON.stringify({ ...result.result, before: result.board }), { mode: 0o600, flag: "wx" });
  console.log("Read section, followed " + result.incoming.length + " edge, previewed and committed revision " + result.result.revision + ". Private review link saved to the result file; do not publish it.");
}
