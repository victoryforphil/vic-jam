import { DurableObject } from "cloudflare:workers";
import type { Board } from "../../app/src/board/model.ts";
import { matchesGrant } from "./auth.ts";

type Result = { status: number; board: Board } | { status: number; error: string };
type Snapshot = { owner: string; document: string; revision: number };
const denied = { status: 403, error: "Board access denied." };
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

    // No awaits between the revision check and the commit. Snapshot and receipt succeed together.
    this.ctx.storage.transactionSync(() => {
      sql.exec("UPDATE board SET document = ?, revision = ? WHERE id = 1", JSON.stringify(board), board.revision);
      sql.exec("INSERT INTO receipts VALUES (?, ?, ?)", requestId, fingerprint, board.revision);
      sql.exec("DELETE FROM receipts WHERE id IN (SELECT id FROM receipts ORDER BY revision DESC LIMIT -1 OFFSET 64)");
    });
    return { status: 200, board };
  }
}
