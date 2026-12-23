import type { LibraryPage, LibrarySort } from "./library-model.ts";

// signin: no verified session (403, a redirect or an HTML page). offline: the network or Worker can't be reached.
export type LibraryErrorKind = "signin" | "offline" | "missing" | "deleted" | "conflict" | "full" | "invalid" | "server";

export class LibraryError extends Error {
  readonly kind: LibraryErrorKind;
  readonly status: number;
  readonly detail: { revision?: number; title?: string };

  constructor(kind: LibraryErrorKind, status: number, message: string, detail: LibraryError["detail"] = {}) {
    super(message);
    this.name = "LibraryError";
    this.kind = kind;
    this.status = status;
    this.detail = detail;
  }
}

export type RefreshRow =
  | { id: string; state: "ok"; title: string; revision: number; editedAt: number | null; canDelete?: boolean }
  | { id: string; state: "unavailable" | "stale" | "unlisted" | "deleted" };
export type ImportCounts = { added: number; present: number; removed: number; skipped: number; full: number };
export type AddOutcome = "added" | "restored" | "present";

// Same-origin only. The Access cookie is the identity; no token is read, stored or sent from here.
export function libraryService(origin: string = location.origin, fetcher: typeof fetch = fetch) {
  async function send(method: string, path: string, body?: object) {
    let response: Response;
    try {
      response = await fetcher(origin + "/api/library" + path, {
        method, body: body && JSON.stringify(body), credentials: "same-origin", cache: "no-store",
        // An Access sign-in redirect must be seen, not followed into an HTML page.
        redirect: "manual", signal: AbortSignal.timeout(15_000),
        headers: body ? { "Content-Type": "application/json" } : undefined,
      });
    } catch {
      throw new LibraryError("offline", 0, "Can’t reach My documents. Check your connection and try again.");
    }
    if (response.type === "opaqueredirect" || response.status === 401 || response.status === 403 || response.redirected) {
      throw new LibraryError("signin", response.status, "Sign in again to see My documents.");
    }
    let data: any;
    if (response.headers.get("Content-Type")?.startsWith("application/json")) {
      try { data = await response.json(); } catch { /* handled below */ }
    }
    if (data === undefined) {
      // A session page or proxy error, never a library answer.
      throw response.ok || response.status < 500
        ? new LibraryError("signin", response.status, "Sign in again to see My documents.")
        : new LibraryError("server", response.status, "My documents is unavailable. Try again shortly.");
    }
    if (response.ok) return data;
    const message = typeof data.error === "string" ? data.error : "My documents couldn’t complete that.";
    const kind = response.status === 404 ? "missing" : response.status === 410 ? "deleted" : response.status === 409 ? (data.outcome === "full" ? "full" : "conflict")
      : response.status >= 500 ? "server" : "invalid";
    throw new LibraryError(kind, response.status, message, { revision: data.revision, title: data.title });
  }

  const id = encodeURIComponent;
  return {
    list: (options: { sort: LibrarySort; query: string; offset: number }): Promise<LibraryPage> => send("GET",
      "?" + new URLSearchParams({ sort: options.sort, q: options.query, offset: String(options.offset) })),
    // An explicit open, create or add-by-link. Only the user's own action may call this.
    open: (boardId: string): Promise<{ outcome: AddOutcome; entry: { id: string; title: string; revision: number; editedAt: number | null; canDelete?: boolean } }> =>
      send("POST", "/entries", { id: boardId }),
    refresh: async (ids: string[]): Promise<RefreshRow[]> => (await send("POST", "/refresh", { ids })).rows,
    remove: async (boardId: string) => { await send("DELETE", `/entries/${id(boardId)}`); },
    restore: async (boardId: string) => { await send("POST", `/entries/${id(boardId)}/restore`, {}); },
    rename: (boardId: string, title: string, baseRevision: number, requestId: string):
      Promise<{ title: string; revision: number; editedAt: number | null }> =>
      send("PUT", `/entries/${id(boardId)}/title`, { title, baseRevision, requestId }),
    import: (ids: string[]): Promise<ImportCounts> => send("POST", "/import", { ids }),
  };
}

export type LibraryService = ReturnType<typeof libraryService>;
