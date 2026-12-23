import type { LibraryEntry } from "./library-model.ts";
import { libraryLimits } from "./library-model.ts";

const CACHE = "vic-jam:library-cache";
const OWNER = "vic-jam:web-recents-owner";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type LibraryCache = { libraryId: string; savedAt: number; entries: LibraryEntry[] };

function valid(entry: unknown): entry is LibraryEntry {
  const row = entry as Partial<LibraryEntry> | null;
  return !!row && typeof row.id === "string" && typeof row.title === "string" && Number.isFinite(row.openedAt) &&
    (row.editedAt === null || Number.isFinite(row.editedAt)) && (row.revision === null || Number.isSafeInteger(row.revision));
}

// A cached list is a convenience for offline reads. It is keyed by the server's opaque library ID, so a list
// belonging to another Access user is dropped the moment a different ID is seen on this profile.
export function libraryCache(storage: Store) {
  function read(): LibraryCache | undefined {
    try {
      const value = JSON.parse(storage.getItem(CACHE) ?? "null");
      if (typeof value?.libraryId !== "string" || !Number.isFinite(value.savedAt) || !Array.isArray(value.entries)) return undefined;
      return { libraryId: value.libraryId, savedAt: value.savedAt, entries: value.entries.filter(valid).slice(0, libraryLimits.entries) };
    } catch {
      return undefined;
    }
  }

  function clear() {
    try { storage.removeItem(CACHE); } catch { /* Nothing was stored that could be shown. */ }
  }

  function write(libraryId: string, entries: LibraryEntry[], savedAt: number) {
    try { storage.setItem(CACHE, JSON.stringify({ libraryId, savedAt, entries: entries.slice(0, libraryLimits.entries) })); } catch {
      // Storage may be full or blocked; the live list still works.
    }
  }

  // Call with the library ID of every successful response. A different ID wipes the old person's titles.
  function reconcile(libraryId: string) {
    const current = read();
    if (current && current.libraryId !== libraryId) clear();
    return current?.libraryId === libraryId ? current : undefined;
  }

  function merge(libraryId: string, entries: LibraryEntry[], savedAt: number, complete: boolean) {
    const current = reconcile(libraryId);
    const merged = complete || !current ? new Map<string, LibraryEntry>() : new Map(current.entries.map(entry => [entry.id, entry]));
    for (const entry of entries) merged.set(entry.id, entry);
    write(libraryId, [...merged.values()], savedAt);
  }

  function drop(id: string) {
    const current = read();
    if (current) write(current.libraryId, current.entries.filter(entry => entry.id !== id), current.savedAt);
  }

  return { read, clear, write, reconcile, merge, drop };
}

// Proof that this page load has itself received a verified library answer. Saved titles may be shown offline only
// while it matches the saved list's library ID; a fresh load, a sign-in failure or a different ID means no proof,
// because the profile's saved list could belong to whoever used it last.
export function sessionProof() {
  let verified: string | undefined;
  return {
    verify(libraryId: string) { verified = libraryId; },
    revoke() { verified = undefined; },
    current: () => verified,
  };
}
export type SessionProof = ReturnType<typeof sessionProof>;
export const pageSession = sessionProof();

// Browser recents predate accounts. They are never added to a library on their own; the first signed-in
// person who explicitly adds them claims them, and another person's library never sees them as theirs.
export function recentsOwner(storage: Store, libraryId: string, hasRecents: boolean) {
  let owner: string | null = null;
  try { owner = storage.getItem(OWNER); } catch { /* Treated as unclaimed. */ }
  if (owner === libraryId) return "mine" as const;
  if (owner) return "other" as const;
  return hasRecents ? "unclaimed" as const : "mine" as const;
}

export function claimRecents(storage: Store, libraryId: string) {
  try { storage.setItem(OWNER, libraryId); } catch { /* A later visit asks again. */ }
}
