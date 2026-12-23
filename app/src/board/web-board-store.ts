import { validateBoard, type Board } from "./model.ts";
import { webBoardId } from "./web-board-path.ts";
import { isRecentRemoved, setRecentRemoved } from "./recent-visibility.ts";

const RECENTS = "vic-jam:web-recents";
const LAST = "vic-jam:web-last";
const OUTBOX = "vic-jam:web-outbox:";
// Cloud drawings this profile has learned were deleted. Only IDs, capped; no titles or documents.
const DELETED = "vic-jam:web-deleted";
const deletedLimit = 200;

export type Journal = {
  board: Board;
  baseRevision: number | null;
  createTitle?: string;
  attempt?: { board: Board; requestId: string };
  conflict?: boolean;
  /** The user chose the cloud version over these edits. They stay listed, but a new visit doesn't load them. */
  setAside?: boolean;
  /** The opaque account that made these edits. A shared browser keeps everyone's journals together. */
  account?: string;
};

/** Something else wrote this journal. Nothing was overwritten. */
export class JournalTaken extends Error {
  constructor() { super("Another tab changed this recovery draft."); }
}

type Recent = { id: string; title: string };

type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem" | "length" | "key">;

export function webBoardStore(storage: StorageAccess = localStorage) {
  const removed = (id: string) => isRecentRemoved(storage, "cloud", id);

  function entries(): Recent[] {
    const rows: unknown = JSON.parse(storage.getItem(RECENTS) ?? "[]");
    return Array.isArray(rows) ? rows.filter(row => webBoardId.test(row?.id) && typeof row?.title === "string") : [];
  }

  function deletedIds(): string[] {
    try {
      const ids: unknown = JSON.parse(storage.getItem(DELETED) ?? "[]");
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  }

  const isDeleted = (id: string) => deletedIds().includes(id);

  // A deleted drawing leaves Recents and the resume marker for good, so nothing reopens or re-adds it.
  function markDeleted(id: string) {
    try {
      const ids = deletedIds().filter(item => item !== id);
      storage.setItem(DELETED, JSON.stringify([...ids, id].slice(-deletedLimit)));
      storage.setItem(RECENTS, JSON.stringify(entries().filter(row => row.id !== id)));
      if (storage.getItem(LAST) === id) storage.removeItem(LAST);
      setRecentRemoved(storage, "cloud", id, false);
    } catch {
      // Recents are optional; the Worker already refuses the drawing.
    }
  }

  // Startup may resume a hidden board without restoring its Recent entry.
  function remember(board: Board, source: "explicit" | "resume" | "background" = "background") {
    try {
      const { id, title } = board;
      if (isDeleted(id)) return;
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
      if (seen !== storage.getItem(name)) throw new JournalTaken();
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
    const rows: { key: string; board: Board; deleted: boolean; created: boolean; conflict: boolean; setAside: boolean; account?: string }[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(OUTBOX)) continue;
      const key = name.slice(OUTBOX.length);
      try {
        const entry = journal(key).read();
        if (entry) rows.push({ key, board: entry.board, deleted: isDeleted(entry.board.id),
          created: entry.baseRevision !== null, conflict: !!entry.conflict, setAside: !!entry.setAside, account: entry.account });
      } catch {
        // Leave malformed recovery bytes in storage; don't open them as documents.
      }
    }
    return rows;
  }

  /** Journals this account's new visit to this drawing should continue, the likeliest to save first. */
  function pendingDrafts(id: string, account: string) {
    return recoveries().filter(row => row.board.id === id && row.account === account && !row.deleted && !row.setAside)
      .sort((a, b) => Number(a.conflict) - Number(b.conflict) || b.board.revision - a.board.revision)
      .map(row => row.key);
  }

  // Every board an unsynced journal could still send, including a request in flight. Unlike recoveries, this
  // throws on malformed bytes, so image cleanup keeps everything instead of guessing.
  function journaled(): Board[] {
    const boards: Board[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (!name?.startsWith(OUTBOX)) continue;
      const entry = journal(name.slice(OUTBOX.length)).read();
      if (entry) boards.push(entry.board, ...(entry.attempt ? [entry.attempt.board] : []));
    }
    return boards;
  }

  // Loses edits for good, so only the discard in journal-claim.ts calls it: confirmed, and with the journal closed.
  function deleteRecovery(key: string, revision?: number) {
    const draft = journal(key);
    const entry = draft.read();
    if (!entry) return;
    if (revision !== undefined && entry.board.revision !== revision) {
      throw new Error("This recovery draft changed since you opened this list. Nothing was discarded. Close this and look again.");
    }
    draft.write(undefined);
  }

  return {
    recents: () => entries().filter(row => !removed(row.id)),
    setRecentRemoved: (id: string, removed: boolean) => setRecentRemoved(storage, "cloud", id, removed),
    // Forgets this browser's cloud pointers only. Boards, journals and the last-open marker are untouched.
    clearRecents: () => storage.setItem(RECENTS, "[]"),
    remember, last, journal, recoveries, useLocal: () => storage.removeItem(LAST), markDeleted, isDeleted,
    pendingDrafts, journaled, deleteRecovery,
  };
}