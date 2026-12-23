import { validateBoard, type Board } from "./model.ts";
import { webBoardId } from "./web-board-path.ts";
import { isRecentRemoved, setRecentRemoved } from "./recent-visibility.ts";

const RECENTS = "vic-jam:web-recents";
const LAST = "vic-jam:web-last";
const OUTBOX = "vic-jam:web-outbox:";

export type Journal = {
  board: Board;
  baseRevision: number | null;
  createTitle?: string;
  attempt?: { board: Board; requestId: string };
  conflict?: boolean;
};

type Recent = { id: string; title: string };

type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem" | "length" | "key">;

export function webBoardStore(storage: StorageAccess = localStorage) {
  const removed = (id: string) => isRecentRemoved(storage, "cloud", id);

  function entries(): Recent[] {
    const rows: unknown = JSON.parse(storage.getItem(RECENTS) ?? "[]");
    return Array.isArray(rows) ? rows.filter(row => webBoardId.test(row?.id) && typeof row?.title === "string") : [];
  }

  // Startup may resume a hidden board without restoring its Recent entry.
  function remember(board: Board, source: "explicit" | "resume" | "background" = "background") {
    try {
      const { id, title } = board;
      if (source !== "background") storage.setItem(LAST, id);
      const hidden = removed(id);
      if (hidden && source !== "explicit") return;
      const rows = entries();
      const seen = rows.find(row => row.id === id);
      if (source !== "background" || !seen) {
        let next = [{ id, title }, ...rows.filter(row => row.id !== id)];
        if (!seen) {
          // Keep hidden rows out of the visible limit, so Undo only changes visibility.
          let visible = 0;
          next = next.filter(row => (row.id !== id && removed(row.id)) || ++visible <= 30);
        }
        storage.setItem(RECENTS, JSON.stringify(next));
      } else if (seen.title !== title) {
        seen.title = title;
        storage.setItem(RECENTS, JSON.stringify(rows));
      }
      if (hidden) setRecentRemoved(storage, "cloud", id, false);
    } catch {
      // Recents are optional; a journal failure, unlike this, must be shown in the editor.
    }
  }

  function last() {
    const id = storage.getItem(LAST);
    return id && webBoardId.test(id) ? id : undefined;
  }

  function journal(key: string) {
    const name = OUTBOX + key;
    let seen = storage.getItem(name);
    function read(id?: string): Journal | undefined {
      if (seen === null) return undefined;
      const entry = JSON.parse(seen) as Journal;
      entry.board = validateBoard(entry.board);
      if (!webBoardId.test(entry.board.id) || (id && id !== entry.board.id)) throw new Error("Recovery board ID mismatch.");
      if (entry.baseRevision !== null && (!Number.isSafeInteger(entry.baseRevision) || entry.baseRevision < 0 || entry.board.revision <= entry.baseRevision)) {
        throw new Error("Invalid recovery revision.");
      }
      if (entry.createTitle !== undefined && (entry.baseRevision !== null || typeof entry.createTitle !== "string")) {
        throw new Error("Invalid recovery title.");
      }
      if (entry.attempt) {
        entry.attempt.board = validateBoard(entry.attempt.board);
        if (entry.baseRevision === null || entry.attempt.board.id !== entry.board.id || !webBoardId.test(entry.attempt.requestId) ||
            entry.attempt.board.revision <= entry.baseRevision || entry.attempt.board.revision > entry.board.revision) {
          throw new Error("Invalid recovery request.");
        }
      }
      return entry;
    }
    function write(entry?: Journal) {
      if (seen !== storage.getItem(name)) throw new Error("Another tab has this recovery draft open.");
      if (entry) {
        const raw = JSON.stringify(entry);
        if (raw !== seen) storage.setItem(name, raw);
        seen = raw;
      } else {
        if (seen !== null) storage.removeItem(name);
        seen = null;
      }
    }
    return { read, write };
  }

  function recoveries() {
    const rows: { key: string; board: Board }[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(OUTBOX)) continue;
      const key = name.slice(OUTBOX.length);
      try {
        const entry = journal(key).read();
        if (entry) rows.push({ key, board: entry.board });
      } catch {
        // Leave malformed recovery bytes in storage; don't open them as documents.
      }
    }
    return rows;
  }

  return {
    recents: () => entries().filter(row => !removed(row.id)),
    setRecentRemoved: (id: string, removed: boolean) => setRecentRemoved(storage, "cloud", id, removed),
    // Forgets this browser's cloud pointers only. Boards, journals and the last-open marker are untouched.
    clearRecents: () => storage.setItem(RECENTS, "[]"),
    remember, last, journal, recoveries, useLocal: () => storage.removeItem(LAST),
  };
}