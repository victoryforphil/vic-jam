import { invoke, isTauri } from "@tauri-apps/api/core";
import { checkBoardFileSize, parseBoardText, serializeBoardText } from "./portable-file.ts";
import { omitSectionNotes, validateBoard } from "./model.ts";
import { isRecentRemoved, setRecentRemoved, type RecentStorage } from "./recent-visibility.ts";

type Document = { id: string; revision: number; title: string; formatVersion: number };
type StorageAccess = RecentStorage & Partial<Pick<Storage, "key" | "length">>;
export type Draft = { id: string; number: number; title: string; revision: number | null; removed: boolean };
const DRAFTS = "vic-jam:drafts:v1";
const LAST = "vic-jam:last-board";
const CURRENT = "vic-jam:board:";
const PREVIOUS = "vic-jam:previous:";

/** Another tab saved this board after we last read it. Neither copy may replace the other. */
export class DraftConflict extends Error {
  constructor() {
    super("The board changed in another tab. Save a JSON copy before reloading.");
    this.name = "DraftConflict";
  }
}

function pickFile(): Promise<File | null> {
  return new Promise(resolve => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".json,application/json";
    picker.onchange = () => resolve(picker.files?.[0] ?? null);
    picker.oncancel = () => resolve(null);
    picker.click();
  });
}

export function fileName(title: string, extension: ".vicjam.json" | ".svg" | ".png") {
  const clean = title.replace(/[^\p{L}\p{N}_ -]/gu, "").trim();
  const stem = Array.from(clean).slice(0, 60).join("");
  return (stem || "Board") + extension;
}

export async function downloadFile(name: string, contents: string | Blob) {
  if (isTauri()) {
    if (typeof contents === "string") return invoke<boolean>("save_board_file", { name, contents });
    return invoke<boolean>("save_binary_export", await contents.arrayBuffer(), {
      headers: { "x-file-name": encodeURIComponent(name) },
    });
  }
  const type = name.endsWith(".svg") ? "image/svg+xml" : "application/json";
  const url = URL.createObjectURL(typeof contents === "string" ? new Blob([contents], { type }) : contents);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    return true;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export function createBoardFiles<T extends Document>(
  validate: (value: unknown) => T,
  storage?: StorageAccess,
  backup: (previous: T, next: T) => T = previous => previous,
) {
  // Compare exact bytes, since independent tabs may produce the same revision.
  const seen = new Map<string, string>();
  const local = () => storage ?? window.localStorage;

  const parse = (raw: string) => parseBoardText(raw, validate);
  const serialize = (board: T) => serializeBoardText(validate(board));

  function snapshot(prefix: string, id: string) {
    const raw = local().getItem(prefix + id);
    if (raw === null) return null;
    const board = parse(raw);
    if (board.id !== id) throw new Error("Local board ID mismatch. Open a saved copy.");
    return { board, raw };
  }

  function read(prefix: string, id = local().getItem(LAST)) {
    if (!id) return null;
    const entry = snapshot(prefix, id);
    if (entry && prefix === CURRENT) seen.set(id, entry.raw);
    return entry?.board ?? null;
  }

  // The index, last-board pointer and competing saves must use the same lock.
  async function locked<R>(action: () => R): Promise<R> {
    const locks = globalThis.window?.navigator.locks;
    return locks ? await locks.request(DRAFTS, action) : action();
  }

  function draftIds(store: StorageAccess) {
    const index = store.getItem(DRAFTS);
    if (index !== null) {
      const ids: unknown = JSON.parse(index);
      if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && id.length > 0)) {
        throw new Error("The local draft list is unreadable.");
      }
      return ids as string[];
    }
    // One-time migration. Older builds saved no index. Inspect only key names
    // and never read values outside the exact current-board namespace.
    const ids: string[] = [];
    for (let i = 0; i < (store.length ?? 0); i++) {
      const key = store.key?.(i);
      if (key?.startsWith(CURRENT) && key.length > CURRENT.length) ids.push(key.slice(CURRENT.length));
    }
    store.setItem(DRAFTS, JSON.stringify(ids));
    return ids;
  }

  function drafts() {
    return locked(() => draftIds(local()).map((id, index): Draft => {
      const info = { id, number: index + 1, removed: isRecentRemoved(local(), "local", id) };
      try {
        // Listing a newer version must never advance this tab's write baseline.
        const entry = snapshot(CURRENT, id);
        if (entry) return { ...info, title: entry.board.title, revision: entry.board.revision };
      } catch {
        // Keep unreadable bytes intact. Do not surface payloads or parser errors.
      }
      return { ...info, title: "Unavailable draft", revision: null };
    }).reverse());
  }

  function activate(id: string) {
    return locked(() => {
      const entry = snapshot(CURRENT, id);
      if (!entry) throw new Error("Draft unavailable.");
      const store = local();
      store.setItem(LAST, id);
      if (isRecentRemoved(store, "local", id)) setRecentRemoved(store, "local", id, false);
      seen.set(id, entry.raw);
      return entry.board;
    });
  }

  async function save(board: T) {
    const raw = JSON.stringify(validate(board));
    const { id } = board;
    const key = CURRENT + id;

    await locked(() => {
      const store = local();
      const current = store.getItem(key);
      if (current !== raw) {
        if (current !== (seen.get(id) ?? null)) {
          throw new DraftConflict();
        }
        if (current !== null) {
          const previous = parse(current);
          if (board.revision < previous.revision) {
            throw new Error("Refusing to autosave an older revision. Save a JSON copy instead.");
          }
          const recovery = backup(previous, board);
          store.setItem(PREVIOUS + id, recovery === previous ? current : JSON.stringify(recovery));
        }
        store.setItem(key, raw);
      }
      seen.set(id, raw);
      const ids = draftIds(store);
      if (!ids.includes(id)) store.setItem(DRAFTS, JSON.stringify([...ids, id]));
      if (store.getItem(LAST) !== id) store.setItem(LAST, id);
    });
  }

  function importText(text: string) {
    const board = parse(text);
    try {
      const store = local();
      if (store.getItem(CURRENT + board.id) === null && store.getItem(PREVIOUS + board.id) === null) {
        return board;
      }
    } catch (error) {
      // Portable files remain usable when the browser denies site storage.
      if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
    }
    return { ...board, id: crypto.randomUUID() };
  }

  async function open(file: File) {
    checkBoardFileSize(file.size);
    return importText(await file.text());
  }

  async function pick() {
    if (isTauri()) {
      const text = await invoke<string | null>("open_board_file");
      return text === null ? null : importText(text);
    }
    const file = await pickFile();
    return file ? open(file) : null;
  }

  return {
    load: (id?: string) => read(CURRENT, id),
    recover: (id?: string) => read(PREVIOUS, id),
    drafts, activate, save, open, pick, serialize,
    setRecentRemoved: (id: string, removed: boolean) => setRecentRemoved(local(), "local", id, removed),
    download: (board: T) => downloadFile(fileName(board.title, ".vicjam.json"), serialize(board)),
  };
}

export const boardFiles = createBoardFiles(validateBoard, undefined, (previous, board) =>
  omitSectionNotes(previous, new Set(board.nodes.filter(node => node.type === "section" && node.notion).map(node => node.id))));
