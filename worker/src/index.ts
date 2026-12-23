import { maxCommentBytes, readCommentRequest } from "../../app/src/board/comments.ts";
import { imageId, maxImageBytes, pngSize } from "../../app/src/board/image-data.ts";
import { validateBoard, type Board } from "../../app/src/board/model.ts";
import { accountHeader } from "../../app/src/board/account.ts";
import { maxBeatBytes, readBeat } from "../../app/src/board/presence.ts";
import { webBoardId } from "../../app/src/board/web-board-path.ts";
import { accountId, bearerGrant, boardGrantPattern, digest, hasSiteAccess, siteIdentity } from "./auth.ts";
import type { AuthSettings } from "./auth.ts";
import { maxMcpAccessBytes, readMcpScope } from "./mcp-access.ts";
import { httpAgentBatch, submitAgentBatch } from "./agent.ts";
import { maxBytes, payload, safeBoardId } from "./http.ts";
import { handleLibrary } from "./library.ts";
import { handleMcp } from "./mcp.ts";
import { handleNotion } from "./notion.ts";
import type { NotionSettings } from "./notion-session.ts";
import type { EditorAccess } from "./room.ts";
export { NotionReader } from "./notion-session.ts";
export { BoardRoom } from "./room.ts";
export { UserLibrary } from "./user-library.ts";

const localClients = new Set([
  "http://127.0.0.1:1420", "http://localhost:1420", "tauri://localhost",
  "http://tauri.localhost", "https://tauri.localhost",
]);
type Bindings = Env & AuthSettings & NotionSettings;

async function route(request: Request, env: Bindings) {
  const url = new URL(request.url);
  const match = /^\/api\/boards\/([A-Za-z0-9_-]{1,128})(\/edit)?(\/viewer|\/graph|\/agent|\/presence|\/comments|\/mcp-access|\/images\/([a-f0-9]{64}))?$/.exec(url.pathname);
  if (!match) return { status: 404, error: "Unknown board route." };
  const [, id, edit, action, asset] = match;
  const viewer = action === "/viewer", presence = action === "/presence", live = presence || action === "/comments", consent = action === "/mcp-access";
  if ((live || consent) && !webBoardId.test(id)) return { status: 404, error: "Unknown board route." };
  if (edit && (!webBoardId.test(id) || (action && !asset))) return { status: 404, error: "Unknown board route." };
  const deletion = !!edit && !action && request.method === "DELETE";
  if (!deletion && !(live ? ["POST"] : consent ? ["GET", "POST"] : asset ? ["GET", "PUT"] : ["GET", "PUT", viewer ? "DELETE" : "POST"]).includes(request.method)) {
    return { status: 405, error: "Method not allowed." };
  }
  // Presence, comments and MCP access are for signed-in editors of link boards. A private or viewer grant never reaches them.
  const token = edit || live || consent ? undefined : bearerGrant(request);
  let access: EditorAccess;
  if (edit || live || consent) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return { status: 403, error: "Origin denied." };
    // A destructive request, a beat, a comment or a change of MCP access must come from this site's own page. A missing
    // Origin is not enough.
    if ((deletion || live || (consent && request.method === "POST")) && origin !== url.origin) return { status: 403, error: "Origin denied." };
    const identity = await siteIdentity(request, env);
    if (!identity) return { status: 403, error: "Sign in to open this board." };
    access = { identity: await digest(identity) };
  } else {
    if (!token) return { status: 401, error: "Missing or invalid board grant." };
    if (request.method === "POST" && !action && !(await hasSiteAccess(request, env))) {
      return { status: 403, error: "Board creation requires a trusted identity." };
    }
    access = await digest(token);
  }
  const grant = typeof access === "string" ? access : undefined;
  const room = env.BOARDS.getByName(id);
  if (consent && typeof access !== "string") {
    if (request.method === "GET") return room.mcpAccess(access.identity);
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return { status: 415, error: "Send an application/json document." };
    const bytes = await payload(request, maxMcpAccessBytes);
    if (!bytes) return { status: 413, error: "Expected a small MCP access message." };
    let input: unknown;
    try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { /* Refused below. */ }
    const scope = readMcpScope(input);
    return scope ? room.mcpAccess(access.identity, scope) : { status: 400, error: 'Send { "scope": "off" }, "read" or "edit".' };
  }
  if (live) {
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return { status: 415, error: "Send an application/json document." };
    const bytes = await payload(request, presence ? maxBeatBytes : maxCommentBytes);
    if (!bytes) return { status: 413, error: presence ? "Expected a small presence message." : "Expected a comment up to 16 KiB." };
    let input: unknown;
    try { input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { /* Refused below. */ }
    if (presence) {
      const beat = readBeat(input);
      return beat ? room.presence(access, beat) : { status: 400, error: "Invalid presence message." };
    }
    const comment = readCommentRequest(input);
    return comment ? room.comments(access, comment) : { status: 400, error: "Invalid comment request." };
  }
  if (grant && (action === "/graph" || action === "/agent")) {
    if (request.method === "GET") {
      return action === "/graph" ? room.graph(grant, url.searchParams.get("section") ?? undefined) : room.audit(grant);
    }
    if (action !== "/agent" || request.method !== "POST") return { status: 405, error: "Use GET for graphs or POST for agent batches." };
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return { status: 415, error: "Send an application/json document." };
    const bytes = await payload(request, maxBytes);
    if (!bytes) return { status: 413, error: "Expected a batch up to 1 MiB." };
    let input;
    try {
      input = httpAgentBatch(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    } catch (error) {
      return { status: 400, error: error instanceof Error ? error.message : "Invalid agent batch." };
    }
    const result = await submitAgentBatch(room, grant, input.reviewToken, input.batch);
    if ("error" in result) return result;
    return { ...result, reviewUrl: url.origin + "/#view=" + id + "." + input.reviewToken };
  }
  if (asset) {
    if (request.method === "GET") return room.image(access, asset);
    if (request.headers.get("Content-Type") !== "image/png") return { status: 415, error: "Expected a PNG image." };
    const bytes = await payload(request, maxImageBytes);
    if (!bytes) return { status: 413, error: "Expected an image up to 8 MiB." };
    try {
      pngSize(bytes);
    } catch {
      return { status: 400, error: "Invalid or oversized PNG image." };
    }
    if (await imageId(bytes) !== asset) return { status: 400, error: "Image ID mismatch." };
    return room.putImage(access, asset, bytes);
  }
  if (deletion && typeof access !== "string") {
    const result = await room.deleteBoard(access);
    // The creator's own pointer goes with the drawing. Other people's rows turn into "Deleted" on their next refresh.
    if (result.status === 200 || result.status === 410) {
      try { await env.LIBRARIES?.getByName(access.identity).remove(id); } catch { /* The pointer is only a cache. */ }
    }
    return result;
  }
  if (request.method === "GET") return viewer && grant ? room.view(grant) : room.read(access);
  if (request.method === "DELETE" && grant) return room.setViewer(grant, null);
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return { status: 415, error: "Send an application/json document." };
  }

  let board: Board;
  let body;
  try {
    const bytes = await payload(request, maxBytes);
    if (!bytes) return { status: 413, error: "Expected a board body up to 1 MiB." };
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (viewer && grant) {
      if (typeof body.viewerToken !== "string" || !boardGrantPattern.test(body.viewerToken) || body.viewerToken === token) {
        return { status: 400, error: "Expected an independent viewer grant." };
      }
      return room.setViewer(grant, await digest(body.viewerToken));
    }
    board = validateBoard(body.board);
  } catch {
    return { status: 400, error: "Invalid board document." };
  }
  if (id !== board.id) return { status: 400, error: "Board ID must match the request." };
  if (request.method === "POST") {
    if (edit && (board.revision !== 0 || board.nodes.length || board.edges.length)) {
      return { status: 400, error: "New web boards must start blank." };
    }
    return room.create(access, board);
  }

  const { baseRevision, requestId } = body;
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
      typeof requestId !== "string" || !safeBoardId.test(requestId)) {
    return { status: 400, error: "Expected a base revision and request ID." };
  }
  const fingerprint = await digest(JSON.stringify({ board, baseRevision }));
  return room.save(access, board, baseRevision, requestId, fingerprint);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") return handleMcp(request, env, url);
    if (!url.pathname.startsWith("/api/")) {
      // Static assets are served first. Only app routes may fall back to the shell.
      if ((request.method === "GET" || request.method === "HEAD") &&
          (url.pathname === "/desktop" || /^\/documents\/?$/.test(url.pathname) || /^\/b\/[\w-]*\/?$/.test(url.pathname))) {
        return env.ASSETS.fetch(new Request(new URL("/", url), request));
      }
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    const origin = request.headers.get("Origin");
    const headers = new Headers({ "Cache-Control": "no-store", "Vary": "Origin" });
    if (origin && origin !== url.origin) {
      if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || !localClients.has(origin)) {
        return Response.json({ error: "Origin denied." }, { status: 403, headers });
      }
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    // Checked before any route reads or writes, so a request pinned to one account never runs as another.
    const pinned = request.headers.get(accountHeader);
    if (pinned !== null && pinned !== await accountId(request, env)) {
      return Response.json({ error: "Signed in as another account, or signed out." }, { status: 401, headers });
    }
    if (url.pathname.startsWith("/api/notion/")) return handleNotion(request, env, url, headers);
    if (url.pathname === "/api/library" || url.pathname.startsWith("/api/library/")) return handleLibrary(request, env, url, headers);
    try {
      if (url.pathname === "/api/desktop-session" && request.method === "GET") {
        const account = await accountId(request, env);
        if (account) headers.set(accountHeader, account);
        return new Response(null, { status: account ? 204 : 403, headers });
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
