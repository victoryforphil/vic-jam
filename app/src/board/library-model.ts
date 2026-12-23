import { webBoardId } from "./web-board-path.ts";

// Shared by the Worker (authoritative) and the browser (cached, offline list).
export const libraryLimits = { entries: 500, page: 50, title: 200, query: 100, batch: 30 } as const;

export type LibrarySort = "opened" | "edited" | "title";
export const librarySorts: readonly LibrarySort[] = ["opened", "edited", "title"];

// A pointer to a link board. It never carries a token, link or document.
export type LibraryEntry = {
  id: string;
  title: string;
  openedAt: number;
  editedAt: number | null;
  revision: number | null;
};

export type LibraryPage = {
  libraryId: string;
  entries: LibraryEntry[];
  total: number;
  nextOffset?: number;
  serverTime: number;
};

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function cachedTitle(title: string) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, libraryLimits.title);
  return clean || "Untitled";
}

export function foldQuery(query: string) {
  return query.normalize("NFKC").trim().slice(0, libraryLimits.query).toLowerCase();
}

// Every order ends in the ID, so equal timestamps and titles never shuffle between refreshes.
export function sortEntries(entries: readonly LibraryEntry[], sort: LibrarySort): LibraryEntry[] {
  const byId = (a: LibraryEntry, b: LibraryEntry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const compare: Record<LibrarySort, (a: LibraryEntry, b: LibraryEntry) => number> = {
    opened: (a, b) => b.openedAt - a.openedAt,
    edited: (a, b) => (b.editedAt ?? 0) - (a.editedAt ?? 0) || b.openedAt - a.openedAt,
    title: (a, b) => collator.compare(a.title, b.title),
  };
  return [...entries].sort((a, b) => compare[sort](a, b) || byId(a, b));
}

export function searchEntries(entries: readonly LibraryEntry[], query: string): LibraryEntry[] {
  const needle = foldQuery(query);
  return needle ? entries.filter(entry => entry.title.normalize("NFKC").toLowerCase().includes(needle)) : [...entries];
}

export function pageEntries(entries: readonly LibraryEntry[], offset = 0, size: number = libraryLimits.page) {
  const slice = entries.slice(offset, offset + size);
  return { entries: slice, total: entries.length, ...(offset + size < entries.length && { nextOffset: offset + size }) };
}

// Accepts a bare canonical ID or a same-site /b/<uuid> address. Review links and other paths are refused.
export function boardIdFromLink(text: string, origin: string): string | undefined {
  const value = text.trim();
  if (webBoardId.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin !== origin || url.hash || url.username || url.password) return undefined;
    const id = /^\/b\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    return id && webBoardId.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}
