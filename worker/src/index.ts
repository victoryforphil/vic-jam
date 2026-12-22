import { validateBoard } from "../../app/src/board/model.ts";
import type { Board } from "../../app/src/board/model.ts";
import { digest, mayCreate } from "./auth.ts";
import type { AuthSettings } from "./auth.ts";
export { BoardRoom } from "./room.ts";

const localClients = new Set([
  "http://127.0.0.1:1420", "http://localhost:1420", "tauri://localhost",
  "http://tauri.localhost", "https://tauri.localhost",
]);
const maxBytes = 1024 * 1024;
const safeId = /^[A-Za-z0-9_-]{1,128}$/;
type Bindings = Env & AuthSettings;

async function payload(request: Request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > maxBytes) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let source = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    source += decoder.decode(value, { stream: true });
  }
  return JSON.parse(source + decoder.decode());
}

async function route(request: Request, env: Bindings) {
  const match = /^\/api\/boards\/([A-Za-z0-9_-]{1,128})(\/viewer)?$/.exec(new URL(request.url).pathname);
  const id = match?.[1];
  const viewer = match?.[2];
  if (!id) return { status: 404, error: "Unknown board route." };
  if (!["GET", "PUT", viewer ? "DELETE" : "POST"].includes(request.method)) return { status: 405, error: "Method not allowed." };
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token) return { status: 401, error: "Missing or invalid board grant." };
  if (request.method === "POST" && !(await mayCreate(request, env))) {
    return { status: 403, error: "Board creation requires a trusted identity." };
  }
  const grant = await digest(token);
  const room = env.BOARDS.getByName(id);
  if (request.method === "GET") return viewer ? room.view(grant) : room.read(grant);
  if (request.method === "DELETE") return room.setViewer(grant, null);
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return { status: 415, error: "Send an application/json document." };
  }

  let board: Board;
  let body;
  try {
    body = await payload(request);
    if (body === null) return { status: 413, error: "Expected a board body up to 1 MiB." };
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
      const { status, ...data } = await route(request, env);
      return Response.json(data, { status, headers });
    } catch {
      return Response.json({ error: "Board service unavailable. Retry or save a local copy." }, { status: 503, headers });
    }
  },
} satisfies ExportedHandler<Bindings>;
