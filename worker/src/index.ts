import { imageId, maxImageBytes, pngSize } from "../../app/src/board/image-data.ts";
import { validateBoard } from "../../app/src/board/model.ts";
import type { Board } from "../../app/src/board/model.ts";
import { digest, mayCreate } from "./auth.ts";
import type { AuthSettings } from "./auth.ts";
import { agentBatch } from "./agent.ts";
export { BoardRoom } from "./room.ts";

const localClients = new Set([
  "http://127.0.0.1:1420", "http://localhost:1420", "tauri://localhost",
  "http://tauri.localhost", "https://tauri.localhost",
]);
const maxBytes = 1024 * 1024;
const safeId = /^[A-Za-z0-9_-]{1,128}$/;
type Bindings = Env & AuthSettings;

async function payload(request: Request, limit: number) {
  if (!request.body || Number(request.headers.get("Content-Length")) > limit) return null;
  const reader = request.body.getReader();
  let bytes = 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}

async function route(request: Request, env: Bindings) {
  const url = new URL(request.url);
  const match = /^\/api\/boards\/([A-Za-z0-9_-]{1,128})(\/viewer|\/graph|\/agent|\/images\/([a-f0-9]{64}))?$/.exec(url.pathname);
  const id = match?.[1];
  const viewer = match?.[2] === "/viewer";
  const asset = match?.[3];
  if (asset && !["GET", "PUT"].includes(request.method)) return { status: 405, error: "Method not allowed." };
  if (!id) return { status: 404, error: "Unknown board route." };
  if (!["GET", "PUT", viewer ? "DELETE" : "POST"].includes(request.method)) return { status: 405, error: "Method not allowed." };
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) return { status: 401, error: "Missing or invalid board grant." };
  if (request.method === "POST" && !match?.[2] && !(await mayCreate(request, env))) {
    return { status: 403, error: "Board creation requires a trusted identity." };
  }
  const grant = await digest(token);
  const room = env.BOARDS.getByName(id);
  if (match?.[2] === "/graph" || match?.[2] === "/agent") {
    if (request.method === "GET") {
      return match[2] === "/graph" ? room.graph(grant, url.searchParams.get("section") ?? undefined) : room.audit(grant);
    }
    if (match[2] !== "/agent" || request.method !== "POST") return { status: 405, error: "Use GET for graphs or POST for agent batches." };
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return { status: 415, error: "Send an application/json document." };
    const bytes = await payload(request, maxBytes);
    if (!bytes) return { status: 413, error: "Expected a batch up to 1 MiB." };
    let batch;
    try {
      batch = agentBatch(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    } catch (error) {
      return { status: 400, error: error instanceof Error ? error.message : "Invalid agent batch." };
    }
    const reviewGrant = await digest(batch.reviewToken);
    const fingerprint = await digest(JSON.stringify({
      baseRevision: batch.baseRevision, requestId: batch.requestId, actor: batch.actor, edits: batch.edits, reviewGrant,
    }));
    const result = await room.agent(grant, reviewGrant, batch, fingerprint);
    if ("error" in result) return result;
    return { ...result, reviewUrl: url.origin + "/#view=" + id + "." + batch.reviewToken };
  }
  if (asset) {
    if (request.method === "GET") return room.image(grant, asset);
    if (request.headers.get("Content-Type") !== "image/png") return { status: 415, error: "Expected a PNG image." };
    const bytes = await payload(request, maxImageBytes);
    if (!bytes) return { status: 413, error: "Expected an image up to 8 MiB." };
    try {
      pngSize(bytes);
    } catch {
      return { status: 400, error: "Invalid or oversized PNG image." };
    }
    if (await imageId(bytes) !== asset) return { status: 400, error: "Image ID mismatch." };
    return room.putImage(grant, asset, bytes);
  }
  if (request.method === "GET") return viewer ? room.view(grant) : room.read(grant);
  if (request.method === "DELETE") return room.setViewer(grant, null);
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return { status: 415, error: "Send an application/json document." };
  }

  let board: Board;
  let body;
  try {
    const bytes = await payload(request, maxBytes);
    if (!bytes) return { status: 413, error: "Expected a board body up to 1 MiB." };
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (viewer) {
      if (typeof body.viewerToken !== "string" || !/^[0-9a-f]{64}$/.test(body.viewerToken) || body.viewerToken === token) {
        return { status: 400, error: "Expected an independent viewer grant." };
      }
      return room.setViewer(grant, await digest(body.viewerToken));
    }
    board = validateBoard(body.board);
  } catch {
    return { status: 400, error: "Invalid board document." };
  }
  if (id !== board.id) return { status: 400, error: "Board ID must match the request." };
  if (request.method === "POST") return room.create(grant, board);

  const { baseRevision, requestId } = body;
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
      typeof requestId !== "string" || !safeId.test(requestId)) {
    return { status: 400, error: "Expected a base revision and request ID." };
  }
  const fingerprint = await digest(JSON.stringify({ board, baseRevision }));
  return room.save(grant, board, baseRevision, requestId, fingerprint);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin" });
    const url = new URL(request.url);
    if (origin && origin !== url.origin) {
      if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || !localClients.has(origin)) {
        return Response.json({ error: "Origin denied." }, { status: 403, headers });
      }
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      if (url.pathname === "/api/desktop-session" && request.method === "GET") {
        return new Response(null, { status: await mayCreate(request, env) ? 204 : 403, headers });
      }
      const result = await route(request, env);
      if ("bytes" in result && result.bytes instanceof Blob) {
        headers.set("Content-Type", "image/png");
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(result.bytes, { headers });
      }
      const { status, ...data } = result;
      return Response.json(data, { status, headers });
    } catch {
      return Response.json({ error: "Board service unavailable. Retry or save a local copy." }, { status: 503, headers });
    }
  },
} satisfies ExportedHandler<Bindings>;
