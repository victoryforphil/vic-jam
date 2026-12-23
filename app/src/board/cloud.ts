/// <reference types="vite/client" />

import { createBoard, validateBoard } from "./model.ts";
import type { Board } from "./model.ts";
import { readAgentAccess, type AgentAccess } from "./agent-access.ts";
import { readDelta, type CommentRequest, type Delta } from "./comments.ts";
import { readPresence, type Beat, type Presence } from "./presence.ts";

export function newOwnerToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export class BoardServiceError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "BoardServiceError";
    this.status = status;
  }
}

// Only the paired desktop relay is text-only. The board document never carries this payload.
async function encodeImage(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

// The origin is deployment configuration. Never take it from a board document or shared link.
export function boardService(
  origin = import.meta.env?.VITE_BOARD_SERVICE_ORIGIN || location.origin,
  relay?: (message: string, signal?: AbortSignal) => Promise<Response>,
) {
  const url = new URL(origin);
  const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  if ((!loopback && url.protocol !== "https:") || url.origin !== origin) {
    throw new Error("Board service requires an HTTPS or local development origin.");
  }

  // A caller's signal (a card scrolled out of view) joins the usual 15 second limit.
  const limited = (signal?: AbortSignal) => signal ? AbortSignal.any([AbortSignal.timeout(15_000), signal]) : AbortSignal.timeout(15_000);

  async function send(method: string, id: string, token: string | undefined, data?: object, path = "", signal?: AbortSignal) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Unsupported cloud board ID.");
    const route = "/api/boards/" + id + path;
    const body = data instanceof Blob ? data : JSON.stringify(data);
    try {
      if (relay) {
        const payload = body instanceof Blob ? await encodeImage(body) : body;
        return await relay(JSON.stringify({ method, path: route, token, body: payload }), signal);
      }
      const headers = new Headers();
      if (token) headers.set("Authorization", "Bearer " + token);
      if (data) headers.set("Content-Type", data instanceof Blob ? "image/png" : "application/json");
      return await fetch(origin + route, {
        method, headers, body,
        signal: limited(signal), redirect: "error", cache: "no-store",
        keepalive: path === "/presence", // A closing window can still say goodbye.
      });
    } catch {
      throw new BoardServiceError(0, "Board service unreachable. Keep your local copy and retry.");
    }
  }

  async function image(id: string, token: string | undefined, asset: string, blob?: Blob, path = "", signal?: AbortSignal) {
    if (!/^[a-f0-9]{64}$/.test(asset)) throw new Error("Invalid image ID.");
    const response = await send(blob ? "PUT" : "GET", id, token, blob, path + "/images/" + asset, signal);
    if (!response.ok) throw new BoardServiceError(response.status, "Image unavailable.");
    return response;
  }

  async function request(method: string, id: string, token: string | undefined, data?: object, path = "", signal?: AbortSignal): Promise<Board> {
    const response = await send(method, id, token, data, path, signal);
    let result;
    try {
      result = await response.json();
    } catch {
      throw new BoardServiceError(response.status, "Invalid board service response. Keep your local copy.");
    }
    if (!response.ok) {
      throw new BoardServiceError(response.status, result?.error ?? "Cloud request failed. Keep your local copy.");
    }
    const board = validateBoard(result.board);
    if (board.id !== id) throw new Error("Board service returned a different board.");
    return board;
  }

  return {
    origin,
    edit: {
      create: (id: string, title: string) => request("POST", id, undefined, { board: createBoard(title, id) }, "/edit"),
      read: (id: string, signal?: AbortSignal) => request("GET", id, undefined, undefined, "/edit", signal),
      save: (board: Board, baseRevision: number, requestId: string) =>
        request("PUT", board.id, undefined, { board: validateBoard(board), baseRevision, requestId }, "/edit"),
      uploadImage: (id: string, asset: string, blob: Blob) => image(id, undefined, asset, blob, "/edit"),
      readImage: async (id: string, asset: string, signal?: AbortSignal) =>
        (await image(id, undefined, asset, undefined, "/edit", signal)).blob(),
      // Says this window is open and learns who else is, plus the saved revision number. Never the document.
      async presence(id: string, beat: Beat, signal?: AbortSignal): Promise<Presence> {
        const response = await send("POST", id, undefined, beat, "/presence", signal);
        if (!response.ok) throw new BoardServiceError(response.status, "Presence unavailable.");
        return readPresence(await response.json());
      },
      // One conversation step, or a plain read. Either way the answer is what changed since the version in the request.
      async comments(id: string, request: CommentRequest, signal?: AbortSignal): Promise<Delta> {
        const response = await send("POST", id, undefined, request, "/comments", signal);
        let result;
        try { result = await response.json(); } catch { throw new BoardServiceError(response.status, "Comments unavailable."); }
        if (!response.ok) throw new BoardServiceError(response.status, result?.error ?? "Comments unavailable.");
        return readDelta(result);
      },
      // Permanent. The Worker deletes only for the verified creator. 410 means it was already deleted, which is the
      // outcome the caller wanted, so a retry after a lost response succeeds.
      async delete(id: string) {
        const response = await send("DELETE", id, undefined, undefined, "/edit");
        if (response.ok || response.status === 410) return;
        let message = "Couldn’t delete this drawing.";
        try { message = (await response.json()).error ?? message; } catch { /* Keep the generic message. */ }
        throw new BoardServiceError(response.status, message);
      },
    },
    /** Reads what the signed-in person allows their agents to do with this drawing or, given a scope, changes it. */
    async agentAccess(id: string, scope?: AgentAccess["scope"]): Promise<AgentAccess> {
      const response = await send(scope ? "POST" : "GET", id, undefined, scope && { scope }, "/mcp-access");
      if (!response.ok) throw new BoardServiceError(response.status, "Agent access unavailable.");
      return readAgentAccess(await response.json());
    },
    uploadImage: (id: string, token: string, asset: string, blob: Blob) => image(id, token, asset, blob),
    readImage: async (id: string, token: string, asset: string) => (await image(id, token, asset)).blob(),
    allowViewer: (id: string, ownerToken: string, viewerToken: string) =>
      request("PUT", id, ownerToken, { viewerToken }, "/viewer"),
    revokeViewer: (id: string, ownerToken: string) => request("DELETE", id, ownerToken, undefined, "/viewer"),
    view: (id: string, viewerToken: string) => request("GET", id, viewerToken, undefined, "/viewer"),
    create: (board: Board, ownerToken: string) =>
      request("POST", board.id, ownerToken, { board: validateBoard(board) }),
    read: (id: string, token: string) => request("GET", id, token),
    save: (board: Board, ownerToken: string, baseRevision: number, requestId: string) =>
      request("PUT", board.id, ownerToken, { board: validateBoard(board), baseRevision, requestId }),
  };
}
