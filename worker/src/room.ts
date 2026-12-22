import { DurableObject } from "cloudflare:workers";
import { imageIds, type Board } from "../../app/src/board/model.ts";
import { matchesGrant } from "./auth.ts";

type Result = { status: number; board: Board } | { status: number; error: string };
type Snapshot = { owner: string; document: string; revision: number };
const denied = { status: 403, error: "Board access denied." };
const missing = { status: 409, error: "Upload missing images before publishing." };
const conflict = { status: 409, error: "The saved board changed. Reopen it before saving again." };

export class BoardRoom extends DurableObject {
  private snapshot(): Snapshot | undefined {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'board'").toArray().length) return undefined;
    return sql.exec<Snapshot>("SELECT owner, document, revision FROM board WHERE id = 1").toArray()[0];
  }

  create(owner: string, board: Board): Result {
    const current = this.snapshot();
    if (current) {
      if (!matchesGrant(current.owner, owner)) return denied;
      if (current.document !== JSON.stringify(board)) return conflict;
      return { status: 200, board };
    }

    if (imageIds(board).size) return missing;
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      sql.exec(`CREATE TABLE board (
        id INTEGER PRIMARY KEY CHECK (id = 1), owner TEXT NOT NULL, document TEXT NOT NULL, revision INTEGER NOT NULL
      )`);
      sql.exec("CREATE TABLE receipts (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, revision INTEGER NOT NULL)");
      sql.exec("INSERT INTO board VALUES (1, ?, ?, ?)", owner, JSON.stringify(board), board.revision);
    });
    return { status: 201, board };
  }

  read(grant: string): Result {
    const current = this.snapshot();
    if (!current || !matchesGrant(current.owner, grant)) return denied;
    return { status: 200, board: JSON.parse(current.document) };
  }

  // A separate table works for rooms created before review links existed.
  setViewer(owner: string, viewer: string | null): Result {
    const current = this.snapshot();
    if (!current || !matchesGrant(current.owner, owner)) return denied;

    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS viewer (id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL)");
    if (viewer) sql.exec("INSERT OR REPLACE INTO viewer VALUES (1, ?)", viewer);
    else sql.exec("DELETE FROM viewer");
    return { status: 200, board: JSON.parse(current.document) };
  }

  view(grant: string): Result {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'viewer'").toArray().length) return denied;
    const viewer = sql.exec<{ hash: string }>("SELECT hash FROM viewer WHERE id = 1").toArray()[0];
    if (!viewer || !matchesGrant(viewer.hash, grant)) return denied;
    const current = this.snapshot();
    return current ? { status: 200, board: JSON.parse(current.document) } : denied;
  }

  private hasImage(id: string) {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'images'").toArray().length > 0 &&
      sql.exec("SELECT 1 FROM images WHERE id = ? AND part = 0", id).toArray().length > 0;
  }

  putImage(grant: string, id: string, bytes: ArrayBuffer) {
    const current = this.snapshot();
    if (!current || !matchesGrant(current.owner, grant)) return denied;
    if (this.hasImage(id)) return { status: 200 };
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      sql.exec("CREATE TABLE IF NOT EXISTS images (id TEXT, part INTEGER, data BLOB NOT NULL, PRIMARY KEY(id, part))");
      // Keep individual rows below Durable Object SQLite's 2 MiB limit.
      const chunk = 1024 * 1024;
      for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
        sql.exec("INSERT INTO images VALUES (?, ?, ?)", id, offset / chunk, bytes.slice(offset, offset + chunk));
      }
    });
    return { status: 201 };
  }

  image(grant: string, id: string) {
    const current = this.snapshot();
    if (!current) return denied;
    if (!matchesGrant(current.owner, grant)) {
      const review = this.view(grant);
      if (!("board" in review) || !imageIds(review.board).has(id)) return denied;
    }
    if (!this.hasImage(id)) return { status: 404, error: "Image unavailable." };
    const parts = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>(
      "SELECT data FROM images WHERE id = ? ORDER BY part", id,
    ).toArray();
    return { status: 200, bytes: new Blob(parts.map(part => part.data)) };
  }

  save(grant: string, board: Board, baseRevision: number, requestId: string, fingerprint: string): Result {
    const current = this.snapshot();
    if (!current || !matchesGrant(current.owner, grant)) return denied;

    const sql = this.ctx.storage.sql;
    const receipt = sql.exec<{ fingerprint: string }>(
      "SELECT fingerprint FROM receipts WHERE id = ?", requestId,
    ).toArray()[0];
    if (receipt) {
      return receipt.fingerprint === fingerprint ? { status: 200, board } : conflict;
    }
    if (baseRevision !== current.revision || board.revision <= baseRevision) return conflict;

    for (const id of imageIds(board)) if (!this.hasImage(id)) return missing;

    // No awaits between the revision check and the commit. Snapshot and receipt succeed together.
    this.ctx.storage.transactionSync(() => {
      sql.exec("UPDATE board SET document = ?, revision = ? WHERE id = 1", JSON.stringify(board), board.revision);
      sql.exec("INSERT INTO receipts VALUES (?, ?, ?)", requestId, fingerprint, board.revision);
      sql.exec("DELETE FROM receipts WHERE id IN (SELECT id FROM receipts ORDER BY revision DESC LIMIT -1 OFFSET 64)");
    });
    return { status: 200, board };
  }
}
