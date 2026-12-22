/// <reference types="vite/client" />

import { validateBoard } from "./model.ts";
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

// The origin is deployment configuration. Never take it from a board document or shared link.
export function boardService(
  origin = import.meta.env?.VITE_BOARD_SERVICE_ORIGIN || location.origin,
  relay?: (message: string) => Promise<Response>,
) {
  const url = new URL(origin);
  const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
  if ((!loopback && url.protocol !== "https:") || url.origin !== origin) {
    throw new Error("Board service requires an HTTPS or local development origin.");
  }

  async function request(method: string, id: string, token: string, data?: object, path = ""): Promise<Board> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Unsupported cloud board ID.");
    const route = "/api/boards/" + id + path;
    const body = data ? JSON.stringify(data) : undefined;
    let response: Response;
    try {
      if (relay) {
        response = await relay(JSON.stringify({ method, path: route, token, body }));
      } else {
        const headers = new Headers({ Authorization: "Bearer " + token });
        if (data) headers.set("Content-Type", "application/json");
        response = await fetch(origin + route, {
          method, headers, body,
          signal: AbortSignal.timeout(15_000), redirect: "error", cache: "no-store",
        });
      }
    } catch {
      throw new BoardServiceError(0, "Board service unreachable. Keep your local copy and retry.");
    }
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
