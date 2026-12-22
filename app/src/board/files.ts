import { invoke, isTauri } from "@tauri-apps/api/core";

type Document = { id: string; revision: number; title: string; formatVersion: number };
type StorageAccess = Pick<Storage, "getItem" | "setItem">;
const LAST = "vic-jam:last-board";
const CURRENT = "vic-jam:board:";
const PREVIOUS = "vic-jam:previous:";
const MAX_BYTES = 16 * 1024 * 1024;

function checkSize(bytes: number) {
  if (bytes > MAX_BYTES) throw new Error("Board files are limited to 16 MiB.");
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

function fileName(title: string) {
  const stem = title.replace(/[^\p{L}\p{N}_ -]/gu, "").trim().slice(0, 60);
  return (stem || "Board") + ".vicjam.json";
}

async function downloadJson(name: string, contents: string) {
  if (isTauri()) return invoke<boolean>("save_board_file", { name, contents });
  const url = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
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
) {
  // Compare exact bytes, since independent tabs may produce the same revision.
  const seen = new Map<string, string>();
  const local = () => storage ?? window.localStorage;

  function parse(raw: string) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error("Invalid JSON. Open an intact Vic Jam board file.");
    }
    return validate(value);
  }

  function serialize(board: T) {
    const text = JSON.stringify(validate(board), null, 2) + "\n";
    checkSize(new Blob([text]).size);
    return text;
  }

  function read(prefix: string, id = local().getItem(LAST)) {
    if (!id) return null;
    const raw = local().getItem(prefix + id);
    if (raw === null) return null;
    const board = parse(raw);
    if (board.id !== id) throw new Error("Local board ID mismatch. Open a saved copy.");
    if (prefix === CURRENT) seen.set(id, raw);
    return board;
  }

  async function save(board: T) {
    const raw = JSON.stringify(validate(board));
    const { id } = board;
    const key = CURRENT + id;

    function commit() {
      const store = local();
      const current = store.getItem(key);
      if (current !== raw) {
        if (current !== (seen.get(id) ?? null)) {
          throw new Error("The board changed in another tab. Save a JSON copy before reloading.");
        }
        if (current !== null) {
          if (board.revision < parse(current).revision) {
            throw new Error("Refusing to autosave an older revision. Save a JSON copy instead.");
          }
          store.setItem(PREVIOUS + id, current);
        }
        store.setItem(key, raw);
      }
      seen.set(id, raw);
      if (store.getItem(LAST) !== id) store.setItem(LAST, id);
    }

    // Web Locks serialize the compare and write across same-origin tabs.
    const locks = globalThis.window?.navigator.locks;
    if (locks) await locks.request(key, commit);
    else commit();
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
    checkSize(file.size);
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
    save, open, pick, serialize,
    download: (board: T) => downloadJson(fileName(board.title), serialize(board)),
  };
}
