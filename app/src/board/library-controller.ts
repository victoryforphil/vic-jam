import { libraryCache, claimRecents, pageSession, recentsOwner, type SessionProof } from "./library-cache.ts";
import { LibraryError, type ImportCounts, type LibraryService } from "./library-client.ts";
import {
  boardIdFromLink, libraryLimits, searchEntries, sortEntries,
  type LibraryEntry, type LibrarySort,
} from "./library-model.ts";

export type Row = LibraryEntry & {
  unavailable?: boolean;
  /** Someone deleted this drawing for everyone. The row can only be removed from this list. */
  deleted?: boolean;
  /** What the Worker says about this person: true only for the verified creator. Unknown until a refresh answers. */
  canDelete?: boolean;
  busy?: "remove" | "rename" | "delete";
};
export type Phase = "loading" | "ready" | "signin" | "offline" | "error";
export type RecentsState = "none" | "unclaimed" | "other";
export type LibraryState = {
  phase: Phase;
  rows: Row[];
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  sort: LibrarySort;
  query: string;
  libraryId?: string;
  syncedAt?: number;
  /** True when rows are the last list saved on this device, not an answer from the server. */
  fromCache: boolean;
  message?: string;
  notice?: { text: string; undo?: { id: string; title: string } };
  errors: Record<string, string>;
  recents: { state: RecentsState; count: number };
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Recent = { id: string; title: string };
type Deps = {
  service: LibraryService;
  storage: Store;
  origin: string;
  /** Visible cloud recents saved by this browser before My documents. */
  browserRecents: () => Recent[];
  clearBrowserRecents: () => void;
  /** Permanent deletion of a cloud drawing, for its creator. Resolves once the Worker has confirmed it. */
  deleteCloud?: (id: string) => Promise<void>;
  /** Tells the rest of this profile (Recents, resume marker) that the drawing is gone. */
  onDeleted?: (id: string) => void;
  now?: () => number;
  requestId?: () => string;
  /** What this page load has verified. Defaults to the shared page session; tests pass their own. */
  session?: SessionProof;
};

const initial: LibraryState = {
  phase: "loading", rows: [], total: 0, hasMore: false, loadingMore: false, sort: "opened", query: "", fromCache: false,
  errors: {}, recents: { state: "none", count: 0 },
};

export function libraryController(deps: Deps) {
  const now = deps.now ?? Date.now;
  const requestId = deps.requestId ?? (() => crypto.randomUUID());
  const cache = libraryCache(deps.storage);
  const session = deps.session ?? pageSession;
  const listeners = new Set<() => void>();
  let state: LibraryState = initial;
  let turn = 0;
  // Drawings deleted from this page. A list that was already on its way must not bring their rows back.
  const deletedHere = new Set<string>();
  let offset = 0;

  function set(patch: Partial<LibraryState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }
  const setRow = (id: string, patch: Partial<Row> | undefined) =>
    set({ rows: state.rows.flatMap(row => row.id !== id ? [row] : patch ? [{ ...row, ...patch }] : []) });
  const fail = (id: string, message?: string) => {
    const { [id]: _, ...rest } = state.errors;
    set({ errors: message ? { ...rest, [id]: message } : rest });
  };

  function recents(libraryId: string) {
    const rows = deps.browserRecents();
    const status = recentsOwner(deps.storage, libraryId, rows.length > 0);
    if (status === "mine") claimRecents(deps.storage, libraryId);
    return { state: status === "mine" ? "none" as const : status, count: rows.length };
  }

  // Offline and server failures show the last saved list, searched and sorted here instead of by the server, but
  // only for the session this page has already verified. A clean load with no verified identity shows no titles.
  function showCached(reason: LibraryError, append: boolean) {
    const proven = session.current();
    const read = proven ? cache.read() : undefined;
    const saved = read && read.libraryId === proven ? read : undefined;
    const all = saved ? searchEntries(sortEntries(saved.entries, state.sort), state.query) : [];
    const rows = all.slice(0, append ? offset + libraryLimits.page : libraryLimits.page);
    offset = rows.length;
    set({
      phase: saved ? "offline" : "error", rows, total: all.length, hasMore: all.length > rows.length,
      loadingMore: false, fromCache: !!saved, syncedAt: saved?.savedAt, libraryId: saved?.libraryId,
      message: saved ? "Showing the last list saved on this device. It may be out of date." : reason.message,
      recents: { state: "none", count: 0 },
    });
  }

  async function refreshVisible(mine: number, ids: string[]) {
    if (!ids.length) return;
    try {
      const rows = await deps.service.refresh(ids.slice(0, libraryLimits.page));
      if (mine !== turn) return;
      const next = state.rows.map(row => {
        const seen = rows.find(item => item.id === row.id);
        if (seen?.state === "ok") return { ...row, title: seen.title, revision: seen.revision, editedAt: seen.editedAt ?? row.editedAt, unavailable: false, deleted: false, canDelete: seen.canDelete === true };
        if (seen?.state === "deleted") return { ...row, deleted: true, unavailable: false, canDelete: false };
        return seen?.state === "unavailable" ? { ...row, unavailable: true } : row;
      });
      set({ rows: next });
      // Keep the saved offline list as fresh as the screen.
      if (state.libraryId) cache.merge(state.libraryId, next.map(({ unavailable: _, busy: __, deleted: ___, canDelete: ____, ...entry }) => entry), state.syncedAt ?? now(), false);
    } catch {
      // Cached titles are already on screen; a refresh is a bonus, never a blocker.
    }
  }

  async function load(options: { sort?: LibrarySort; query?: string; append?: boolean } = {}) {
    const mine = ++turn;
    const append = !!options.append;
    const sort = options.sort ?? state.sort, query = options.query ?? state.query;
    if (!append) offset = 0;
    set({ sort, query, loadingMore: append, ...(!append && { phase: state.rows.length ? state.phase : "loading", message: undefined }) });
    try {
      const page = await deps.service.list({ sort, query, offset });
      if (mine !== turn) return;
      const late = page.entries.filter(entry => deletedHere.has(entry.id)).length;
      const listed = page.entries.filter(entry => !deletedHere.has(entry.id));
      const savedAt = now();
      session.verify(page.libraryId);
      cache.merge(page.libraryId, listed, savedAt, !query && !page.nextOffset && !append);
      const rows: Row[] = append ? [...state.rows, ...listed.filter(entry => !state.rows.some(row => row.id === entry.id))] : listed;
      offset = page.nextOffset ?? offset + page.entries.length;
      set({
        phase: "ready", rows, total: page.total - late, hasMore: page.nextOffset !== undefined, loadingMore: false, fromCache: false,
        libraryId: page.libraryId, syncedAt: savedAt, message: undefined, recents: recents(page.libraryId),
      });
      void refreshVisible(mine, listed.map(entry => entry.id));
    } catch (error) {
      if (mine !== turn) return;
      const reason = error instanceof LibraryError ? error : new LibraryError("offline", 0, "Can’t reach My documents.");
      if (reason.kind === "signin") {
        // Never show a saved list while the session is unproven: it could belong to someone else on this profile.
        session.revoke();
        set({ phase: "signin", rows: [], total: 0, hasMore: false, loadingMore: false, fromCache: false, message: reason.message,
          recents: { state: "none", count: 0 } });
      } else showCached(reason, append);
    }
  }

  async function remove(id: string) {
    const row = state.rows.find(item => item.id === id);
    if (!row || row.busy) return;
    fail(id);
    setRow(id, { busy: "remove" });
    try {
      await deps.service.remove(id);
      cache.drop(id);
      set({ rows: state.rows.filter(item => item.id !== id), total: Math.max(0, state.total - 1),
        notice: row.deleted ? { text: `“${row.title}” removed from My documents. Its creator had already deleted it.` } : { text: `“${row.title}” removed from My documents. The drawing, its links and other people’s lists are unchanged.`, undo: { id, title: row.title } } });
    } catch (error) {
      setRow(id, { busy: undefined });
      fail(id, error instanceof LibraryError && error.kind === "signin" ? error.message : "Couldn’t remove this document. Nothing changed. Try again.");
    }
  }

  // Permanent and for everyone. The row stays until the Worker answers, so nothing disappears on a failed request.
  // Returns the reason on failure so the confirmation can keep its place and say what happened.
  async function deleteDrawing(id: string): Promise<{ ok: true } | { ok: false; message: string }> {
    const row = state.rows.find(item => item.id === id);
    if (!row || row.busy || !deps.deleteCloud) return { ok: false, message: "This drawing can’t be deleted right now." };
    fail(id);
    setRow(id, { busy: "delete" });
    try {
      await deps.deleteCloud(id);
    } catch (error) {
      setRow(id, { busy: undefined });
      const status = (error as { status?: number }).status;
      // The Worker refused, so nothing changed. Without an answer the deletion may have gone through.
      const message = status === 403 || status === 404 ? `${(error as Error).message} Nothing was deleted.`
        : "The board service didn’t confirm the deletion, so this drawing may or may not be gone. Check your connection and try again. Trying again is safe.";
      return { ok: false, message };
    }
    deletedHere.add(id);
    cache.drop(id);
    deps.onDeleted?.(id);
    set({ rows: state.rows.filter(item => item.id !== id), total: Math.max(0, state.total - 1),
      notice: { text: `“${row.title}” was deleted for everyone. It can’t be restored.` } });
    return { ok: true };
  }

  async function undo() {
    const undo = state.notice?.undo;
    if (!undo) return;
    try {
      await deps.service.restore(undo.id);
      set({ notice: { text: `“${undo.title}” restored to My documents.` } });
      await load();
    } catch (error) {
      set({ notice: { text: error instanceof LibraryError && error.kind === "full"
        ? error.message : "Couldn’t restore it. Open the drawing to add it back.", undo } });
    }
  }

  async function rename(id: string, title: string) {
    const row = state.rows.find(item => item.id === id);
    if (!row || row.busy) return false;
    const clean = title.trim();
    if (!clean || clean.length > libraryLimits.title) {
      fail(id, `Enter a title of 1 to ${libraryLimits.title} characters.`);
      return false;
    }
    if (row.revision === null) {
      fail(id, "Refresh the list, then try again.");
      return false;
    }
    fail(id);
    setRow(id, { busy: "rename" });
    try {
      const saved = await deps.service.rename(id, clean, row.revision, requestId());
      setRow(id, { busy: undefined, title: saved.title, revision: saved.revision, editedAt: saved.editedAt ?? row.editedAt });
      set({ notice: { text: `Renamed to “${saved.title}”.` } });
      return true;
    } catch (error) {
      setRow(id, { busy: undefined });
      if (error instanceof LibraryError && error.kind === "conflict") {
        // Adopt the live revision so a deliberate retry replaces it, never silently.
        if (error.detail.title !== undefined && error.detail.revision !== undefined) {
          setRow(id, { title: error.detail.title, revision: error.detail.revision });
        }
        fail(id, `This document changed${error.detail.title ? ` and is now “${error.detail.title}”` : ""}. Review it, then rename again to replace that title.`);
      } else if (error instanceof LibraryError && error.kind === "deleted") {
        setRow(id, { deleted: true, canDelete: false });
        fail(id, "This drawing was deleted by its creator, so it can’t be renamed.");
      } else if (error instanceof LibraryError && error.kind === "missing") {
        setRow(id, { unavailable: true });
        fail(id, "This document is unavailable, so it can’t be renamed.");
      } else {
        fail(id, error instanceof LibraryError && error.kind === "signin" ? error.message : "Couldn’t rename. Nothing changed. Try again.");
      }
      return false;
    }
  }

  async function addLink(text: string) {
    const id = boardIdFromLink(text, deps.origin);
    if (!id) {
      const review = /[#?&]view=/.test(text);
      return { ok: false as const, message: review
        ? "That is a review link. My documents holds editable boards only, so review links are never saved."
        : "Paste a board address from this site, like /b/ followed by the board ID." };
    }
    try {
      const { outcome, entry } = await deps.service.open(id);
      set({ notice: { text: outcome === "present" ? `“${entry.title}” is already in My documents.` : `“${entry.title}” ${outcome === "restored" ? "restored to" : "added to"} My documents.` } });
      await load();
      return { ok: true as const, id };
    } catch (error) {
      const message = error instanceof LibraryError ? (error.kind === "deleted" ? "That drawing was deleted by its creator."
        : error.kind === "missing" ? "No editable board was found at that address for your account."
        : error.message) : "Couldn’t add that board.";
      return { ok: false as const, message };
    }
  }

  function summary(total: ImportCounts) {
    const parts = [`${total.added} added`];
    if (total.present) parts.push(`${total.present} already listed`);
    if (total.removed) parts.push(`${total.removed} skipped because you removed ${total.removed === 1 ? "it" : "them"} earlier`);
    if (total.full) parts.push(`${total.full} not added because My documents is full`);
    if (total.skipped) parts.push(`${total.skipped} skipped (not found or not editable by your account)`);
    return parts.join(", ") + ".";
  }

  async function importRecents() {
    const ids = deps.browserRecents().map(row => row.id);
    if (!ids.length || state.recents.state === "other") return;
    const total: ImportCounts = { added: 0, present: 0, removed: 0, skipped: 0, full: 0 };
    try {
      for (let start = 0; start < ids.length; start += libraryLimits.batch) {
        const counts = await deps.service.import(ids.slice(start, start + libraryLimits.batch));
        for (const key of Object.keys(total) as (keyof ImportCounts)[]) total[key] += counts[key];
      }
      if (state.libraryId) claimRecents(deps.storage, state.libraryId);
      set({ notice: { text: summary(total) } });
      await load();
    } catch (error) {
      set({ notice: { text: error instanceof LibraryError && error.kind === "signin" ? error.message
        : "Couldn’t add from this browser. Nothing was imported twice. Try again." } });
    }
  }

  // The recents belong to someone else's session on this browser. Clearing them only forgets pointers.
  function clearOldRecents() {
    deps.clearBrowserRecents();
    if (state.libraryId) claimRecents(deps.storage, state.libraryId);
    set({ recents: { state: "none", count: 0 }, notice: { text: "Old browser recents cleared. No drawings were changed." } });
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load, remove, undo, rename, addLink, importRecents, clearOldRecents, deleteDrawing,
    more: () => state.hasMore && !state.loadingMore ? load({ append: true }) : Promise.resolve(),
    dismiss: () => set({ notice: undefined }),
    // Rows that exist while the library is unreachable: this browser's own recents, offered read-only.
    fallbackRecents: () => deps.browserRecents(),
  };
}

export type LibraryController = ReturnType<typeof libraryController>;
