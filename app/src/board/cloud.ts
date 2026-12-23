/// <reference types="vite/client" />

import { createBoard, validateBoard } from "./model.ts";
import type { Board } from "./model.ts";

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

  // Who else is here. It never touches the drawing, so a failure must not disturb saving.
  async function presence(id: string, body: object, signal?: AbortSignal): Promise<unknown> {
    const response = await send("POST", id, undefined, body, "/presence", signal);
    if (response.status === 204) return undefined;
    let result;
    try { result = await response.json(); } catch { throw new BoardServiceError(response.status, "Invalid presence response."); }
    if (!response.ok) throw new BoardServiceError(response.status, result?.error ?? "Presence unavailable.");
    return result;
  }

  return {
    origin,
    edit: {
      /** Resolves to the parsed answer. Status 0 on the error means unreachable, or signed out on the desktop. */
      presence,
      create: (id: string, title: string) => request("POST", id, undefined, { board: createBoard(title, id) }, "/edit"),
      read: (id: string, signal?: AbortSignal) => request("GET", id, undefined, undefined, "/edit", signal),
      save: (board: Board, baseRevision: number, requestId: string) =>
        request("PUT", board.id, undefined, { board: validateBoard(board), baseRevision, requestId }, "/edit"),
      uploadImage: (id: string, asset: string, blob: Blob) => image(id, undefined, asset, blob, "/edit"),
      readImage: async (id: string, asset: string, signal?: AbortSignal) =>
        (await image(id, undefined, asset, undefined, "/edit", signal)).blob(),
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
