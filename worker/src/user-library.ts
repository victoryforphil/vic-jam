import { DurableObject } from "cloudflare:workers";
import {
  cachedTitle, libraryLimits, pageEntries, searchEntries, sortEntries,
  type LibraryEntry, type LibraryPage, type LibrarySort,
} from "../../app/src/board/library-model.ts";

type Row = {
  id: string; title: string; opened_at: number; edited_at: number | null; revision: number | null; removed_at: number | null;
};
export type Observed = { title: string; revision: number; updatedAt: number | null };
export type AddOutcome = "added" | "restored" | "present" | "removed" | "full";

const entry = (row: Row): LibraryEntry => ({
  id: row.id, title: row.title, openedAt: row.opened_at, editedAt: row.edited_at, revision: row.revision,
});

// One object per verified principal, named by a digest in the Worker. It stores pointers only: a board ID,
// a cached title and times. Opening a board is always re-authorized by the board room, never by this list.
// There is no fetch handler, so the only way in is an RPC call from the Worker with a verified identity.
export class UserLibrary extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS library (key INTEGER PRIMARY KEY CHECK (key = 1), id TEXT NOT NULL)");
    sql.exec(`CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, opened_at INTEGER NOT NULL, edited_at INTEGER, revision INTEGER,
      added_at INTEGER NOT NULL, removed_at INTEGER
    )`);
  }

  // Opaque and random, so a browser cache can tell when another person's library is on the same profile.
  private libraryId() {
    const sql = this.ctx.storage.sql;
    const row = sql.exec<{ id: string }>("SELECT id FROM library WHERE key = 1").toArray()[0];
    if (row) return row.id;
    const id = crypto.randomUUID();
    sql.exec("INSERT INTO library VALUES (1, ?)", id);
    return id;
  }

  private active() {
    return this.ctx.storage.sql.exec<Row>("SELECT * FROM entries WHERE removed_at IS NULL").toArray();
  }

  list(options: { sort: LibrarySort; query: string; offset: number }): LibraryPage {
    const found = searchEntries(sortEntries(this.active().map(entry), options.sort), options.query);
    return { libraryId: this.libraryId(), serverTime: Date.now(), ...pageEntries(found, options.offset) };
  }

  has(id: string) {
    return this.ctx.storage.sql.exec("SELECT 1 FROM entries WHERE id = ? AND removed_at IS NULL", id).toArray().length > 0;
  }

  // An explicit open, create or add-by-link. Background code must call refresh, which can't add or restore.
  // Import passes restore:false and touch:false, so it can neither undo a removal nor reorder what is listed.
  add(id: string, seen: Observed, at = Date.now(), options = { restore: true, touch: true }): AddOutcome {
    const sql = this.ctx.storage.sql;
    const current = sql.exec<Row>("SELECT * FROM entries WHERE id = ?", id).toArray()[0];
    if (current && !current.removed_at) {
      this.write(id, seen, options.touch ? at : undefined);
      return "present";
    }
    if (current && !options.restore) return "removed";
    if (this.active().length >= libraryLimits.entries) return "full";
    const title = cachedTitle(seen.title);
    if (current) {
      sql.exec("UPDATE entries SET title = ?, opened_at = ?, edited_at = ?, revision = ?, removed_at = NULL WHERE id = ?",
        title, at, seen.updatedAt, seen.revision, id);
      return "restored";
    }
    sql.exec("INSERT INTO entries (id, title, opened_at, edited_at, revision, added_at) VALUES (?, ?, ?, ?, ?, ?)",
      id, title, at, seen.updatedAt, seen.revision, at);
    return "added";
  }

  private write(id: string, seen: Observed, openedAt?: number) {
    const sql = this.ctx.storage.sql;
    const title = cachedTitle(seen.title);
    if (openedAt === undefined) {
      sql.exec("UPDATE entries SET title = ?, edited_at = COALESCE(?, edited_at), revision = ? WHERE id = ? AND removed_at IS NULL",
        title, seen.updatedAt, seen.revision, id);
    } else {
      sql.exec("UPDATE entries SET title = ?, opened_at = MAX(opened_at, ?), edited_at = COALESCE(?, edited_at), revision = ? WHERE id = ?",
        title, openedAt, seen.updatedAt, seen.revision, id);
    }
  }

  // Passive: refresh the cached title and times of an entry that is already listed. Never adds or restores.
  refresh(id: string, seen: Observed) {
    if (!this.has(id)) return false;
    this.write(id, seen);
    return true;
  }

  remove(id: string, at = Date.now()) {
    const sql = this.ctx.storage.sql;
    sql.exec("UPDATE entries SET removed_at = ? WHERE id = ? AND removed_at IS NULL", at, id);
    // Tombstones keep background code from re-adding, but they stay bounded.
    sql.exec(`DELETE FROM entries WHERE removed_at IS NOT NULL AND id IN (
      SELECT id FROM entries WHERE removed_at IS NOT NULL ORDER BY removed_at DESC LIMIT -1 OFFSET ?)`, libraryLimits.entries);
    return true;
  }

  // Undo of a removal needs no board check: this entry was already this person's pointer.
  restore(id: string): "restored" | "present" | "missing" | "full" {
    const sql = this.ctx.storage.sql;
    const current = sql.exec<Row>("SELECT * FROM entries WHERE id = ?", id).toArray()[0];
    if (!current) return "missing";
    if (!current.removed_at) return "present";
    if (this.active().length >= libraryLimits.entries) return "full";
    sql.exec("UPDATE entries SET removed_at = NULL WHERE id = ?", id);
    return "restored";
  }
}
