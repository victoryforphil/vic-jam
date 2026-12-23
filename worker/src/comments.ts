import { attribute } from "../../app/src/board/display-name.ts";
import { pageSize, pointOn, replyLimit, threadLimit, type CommentRequest, type Delta } from "../../app/src/board/comments.ts";
import type { Board } from "../../app/src/board/model.ts";

type ThreadRow = {
  id: string; version: number; x: number; y: number; target: string | null; u: number | null; v: number | null;
  resolved_by: number | null; resolved_name: string | null; resolved_time: number | null;
};
type CommentRow = { id: string; thread: string; version: number; author: number; name: string; body: string; time: number };
const refuse = (status: number, error: string) => ({ status, error });

/**
 * The conversations of one room, in tables of their own. Nothing here reads or writes the board, its revision or its
 * edit time. Each change takes the next version number, so a client asks only for what is newer than it has.
 */
export class Discussions {
  private storage: DurableObjectStorage;
  constructor(storage: DurableObjectStorage) { this.storage = storage; }

  private get exists() {
    return this.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'comment_threads'").toArray().length > 0;
  }

  /** Every change touches its thread, so the newest thread has the newest version. 0 means nobody has commented. */
  version(): number {
    return this.exists ? this.storage.sql.exec<{ version: number | null }>("SELECT MAX(version) AS version FROM comment_threads").one().version ?? 0 : 0;
  }

  private createTables() {
    const sql = this.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS comment_authors (n INTEGER PRIMARY KEY, identity TEXT NOT NULL UNIQUE)");
    // `adrift` marks a thread whose item is known to be gone, so later saves don't look for it again.
    sql.exec(`CREATE TABLE IF NOT EXISTS comment_threads (
      id TEXT PRIMARY KEY, version INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL, target TEXT, u REAL, v REAL,
      resolved_by INTEGER, resolved_name TEXT, resolved_time INTEGER, adrift INTEGER NOT NULL DEFAULT 0
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY, thread TEXT NOT NULL, version INTEGER NOT NULL, author INTEGER NOT NULL,
      name TEXT NOT NULL, body TEXT NOT NULL, time INTEGER NOT NULL
    )`);
    sql.exec("CREATE INDEX IF NOT EXISTS comment_threads_version ON comment_threads (version)");
    sql.exec("CREATE INDEX IF NOT EXISTS comments_version ON comments (version)");
    sql.exec("CREATE INDEX IF NOT EXISTS comments_thread ON comments (thread)");
  }

  private author(identity: string) {
    return this.storage.sql.exec<{ n: number }>("SELECT n FROM comment_authors WHERE identity = ?", identity).toArray()[0]?.n;
  }

  /** `identity` is the verified digest. It stays in this class: answers carry a number and `mine`. */
  handle(identity: string, request: CommentRequest, now: number) {
    if (request.op !== "read") {
      const refused = this.storage.transactionSync(() => this.change(identity, request, now));
      if (refused) return refused;
    }
    return { status: 200, ...this.since(identity, request.since) };
  }

  private change(identity: string, request: Exclude<CommentRequest, { op: "read" }>, now: number) {
    if (request.op !== "start" && !this.exists) return refuse(404, "This conversation doesn’t exist.");
    this.createTables();
    const sql = this.storage.sql, { thread, name } = request, next = this.version() + 1;
    const count = (query: string, ...values: string[]) => sql.exec<{ n: number }>(query, ...values).one().n;
    const current = sql.exec<ThreadRow>("SELECT * FROM comment_threads WHERE id = ?", thread).toArray()[0];
    const author = () => this.author(identity) ??
      sql.exec<{ n: number }>("INSERT INTO comment_authors (identity) VALUES (?) RETURNING n", identity).one().n;

    if (request.op === "resolve" || request.op === "reopen") {
      if (!current) return refuse(404, "This conversation doesn’t exist.");
      // Someone else already did it. Their name and time stay.
      if ((current.resolved_time !== null) === (request.op === "resolve")) return;
      const by = request.op === "resolve" ? [author(), name, now] : [null, null, null];
      sql.exec("UPDATE comment_threads SET version = ?, resolved_by = ?, resolved_name = ?, resolved_time = ? WHERE id = ?", next, ...by, thread);
      return;
    }

    const { id, body } = request;
    const sent = sql.exec<CommentRow>("SELECT * FROM comments WHERE id = ?", id).toArray()[0];
    if (sent) {
      // A retry after a lost answer. It already counts.
      if (sent.thread === thread && sent.body === body && sent.author === this.author(identity)) return;
      return refuse(409, "This comment ID is already used.");
    }
    if (request.op === "start") {
      if (current) return refuse(409, "This conversation ID is already used.");
      if (count("SELECT COUNT(*) AS n FROM comment_threads") >= threadLimit) {
        return refuse(409, `A board holds up to ${threadLimit} conversations. Reply in one that exists.`);
      }
      const { at, target = null, spot } = request;
      sql.exec("INSERT INTO comment_threads (id, version, x, y, target, u, v) VALUES (?, ?, ?, ?, ?, ?, ?)",
        thread, next, at.x, at.y, target, spot?.x ?? null, spot?.y ?? null);
    } else {
      if (!current) return refuse(404, "This conversation doesn’t exist.");
      if (count("SELECT COUNT(*) AS n FROM comments WHERE thread = ?", thread) >= replyLimit) {
        return refuse(409, `A conversation holds up to ${replyLimit} comments. Start a new one.`);
      }
      sql.exec("UPDATE comment_threads SET version = ? WHERE id = ?", next, thread);
    }
    sql.exec("INSERT INTO comments VALUES (?, ?, ?, ?, ?, ?, ?)", id, thread, next, author(), name, body, now);
  }

  private since(identity: string, since: number): Delta {
    if (!this.exists) return { version: 0, more: false, threads: [], comments: [] };
    const sql = this.storage.sql, viewer = this.author(identity) ?? 0;
    const credit = (author: number, name: string, time: number) => ({ author, ...attribute(name, String(author), String(viewer)), time });
    const comments = sql.exec<CommentRow>("SELECT * FROM comments WHERE version > ? ORDER BY version LIMIT ?", since, pageSize).toArray();
    const more = comments.length === pageSize;
    const version = more ? comments[comments.length - 1].version : Math.max(since, this.version());
    // A thread can have moved on past this page. Its comments still need it now, and it comes again later.
    const threads = sql.exec<ThreadRow>(`SELECT * FROM comment_threads WHERE (version > ?1 AND version <= ?2)
      OR id IN (SELECT thread FROM comments WHERE version > ?1 AND version <= ?2)`, since, version).toArray();
    return {
      version, more,
      threads: threads.map(row => ({
        id: row.id, version: row.version, at: { x: row.x, y: row.y },
        ...(row.target !== null && { target: row.target, spot: { x: row.u!, y: row.v! } }),
        ...(row.resolved_time !== null && { resolved: credit(row.resolved_by!, row.resolved_name!, row.resolved_time) }),
      })),
      comments: comments.map(({ id, thread, author, name, body, time }) => ({ id, thread, body, ...credit(author, name, time) })),
    };
  }

  /** After a save: a thread whose item just left the board stays where that item last was. `before` is read only then. */
  follow(before: () => Board, after: Board) {
    if (!this.exists) return;
    const sql = this.storage.sql, kept = new Set(after.nodes.map(node => node.id));
    const pinned = sql.exec<Pick<ThreadRow, "id" | "target" | "u" | "v"> & { adrift: number }>(
      "SELECT id, target, u, v, adrift FROM comment_threads WHERE target IS NOT NULL").toArray();
    const changed = pinned.filter(({ target, adrift }) => kept.has(target!) === !!adrift);
    if (!changed.length) return;
    const nodes = changed.some(({ adrift }) => !adrift) ? new Map(before().nodes.map(node => [node.id, node])) : undefined;
    this.storage.transactionSync(() => {
      for (const { id, target, u, v, adrift } of changed) {
        sql.exec("UPDATE comment_threads SET adrift = ? WHERE id = ?", adrift ? 0 : 1, id);
        const node = adrift ? undefined : nodes?.get(target!);
        if (!node) continue;
        const { x, y } = pointOn(node, { x: u!, y: v! });
        sql.exec("UPDATE comment_threads SET x = ?, y = ?, version = ? WHERE id = ?", x, y, this.version() + 1, id);
      }
    });
  }
}
