import { DurableObject } from "cloudflare:workers";
import { applyBatch, imageIds, validateBoard, type Board } from "../../app/src/board/model.ts";
import { matchesGrant } from "./auth.ts";
import { readGraph } from "../../app/src/board/graph-export.ts";
import { agentResult, type AgentBatch, type AgentAcknowledgment } from "./agent.ts";
import type { Beat } from "../../app/src/board/presence.ts";
import type { CommentRequest } from "../../app/src/board/comments.ts";
import { Discussions } from "./comments.ts";
import { McpConsents, type McpScope, type McpSession } from "./mcp-access.ts";
import { Roster } from "./presence.ts";

type Result = { status: number; board: Board } | { status: number; error: string };
type Snapshot = { owner: string; document: string; revision: number };
const storedBoard = ({ document }: Snapshot) => validateBoard(JSON.parse(document));
export type EditorAccess = string | { identity: string };

// Older rooms store a bare grant hash. Only /edit can access rooms with this explicit mode.
const linkMode = "access-link:";
const isLink = (owner: string) => owner.startsWith(linkMode);
const ownsPrivate = (owner: string, grant: string) => !isLink(owner) && matchesGrant(owner, grant);
const canEdit = (owner: string, access: EditorAccess) =>
  typeof access === "string" ? ownsPrivate(owner, access) : isLink(owner);
const denied = { status: 403, error: "Board access denied." };
// A deleted drawing stays deleted. Every route answers with this, never 403 or 404, so clients can stop retrying.
const gone = { status: 410 as const, error: "This drawing was deleted.", deleted: true as const };
const missing = { status: 409, error: "Upload missing images before publishing." };
const conflict = { status: 409, error: "The saved board changed. Reopen it before saving again." };

export class BoardRoom extends DurableObject {
  private roster = new Roster();
  private discussions = new Discussions(this.ctx.storage);
  private consents = new McpConsents(this.ctx.storage);

  // Rooms created before libraries have no stamp. A missing time means unknown, never "now".
  private stamp() {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS stamp (id INTEGER PRIMARY KEY CHECK (id = 1), updated INTEGER NOT NULL)");
    sql.exec("INSERT OR REPLACE INTO stamp VALUES (1, ?)", Date.now());
  }

  // One row, no title or document: a deleted room remembers only that it is deleted.
  private deleted() {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'tombstone'").toArray().length > 0;
  }

  isDeleted() {
    return this.deleted();
  }

  // Only the verified creator of a link board may delete it. Editing is not ownership: any signed-in user can
  // edit a link board, but the stored owner is the digest of whoever created it. Private owner-token boards and
  // rooms created before creators were recorded have no verified creator, so identity can never delete them.
  private isCreator(owner: string, access: EditorAccess) {
    return typeof access !== "string" && isLink(owner) && matchesGrant(owner, linkMode + access.identity);
  }

  // Drops the board, its receipts, images and review or agent state, and writes the tombstone, in one turn.
  // Retrying after a lost response lands on the tombstone and reports 410, which callers treat as done.
  deleteBoard(access: EditorAccess) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current) return { status: 404 as const, error: "Board not found." };
    if (!this.isCreator(current.owner, access)) {
      return { status: 403 as const, error: "Only the person who created this drawing can delete it." };
    }
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const tables = sql.exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      ).toArray();
      for (const { name } of tables) sql.exec(`DROP TABLE "${name.replaceAll('"', '""')}"`);
      sql.exec("CREATE TABLE tombstone (id INTEGER PRIMARY KEY CHECK (id = 1), deleted_at INTEGER NOT NULL)");
      sql.exec("INSERT INTO tombstone VALUES (1, ?)", Date.now());
    });
    this.roster.clear();
    return { status: 200 as const, deleted: true as const };
  }

  // A pointer's view of a link board: enough to list it, never the document or any grant.
  summary(access: EditorAccess) {
    if (this.deleted()) return { status: 410 as const };
    const current = this.snapshot();
    if (!current || typeof access === "string" || !isLink(current.owner)) return { status: 404 as const };
    const sql = this.ctx.storage.sql;
    const stamp = sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'stamp'").toArray().length
      ? sql.exec<{ updated: number }>("SELECT updated FROM stamp WHERE id = 1").toArray()[0] : undefined;
    return { status: 200 as const, title: (JSON.parse(current.document) as Board).title, revision: current.revision,
      updatedAt: stamp?.updated ?? null, canDelete: this.isCreator(current.owner, access) };
  }

  private snapshot(): Snapshot | undefined {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'board'").toArray().length) return undefined;
    return sql.exec<Snapshot>("SELECT owner, document, revision FROM board WHERE id = 1").toArray()[0];
  }

  create(access: EditorAccess, board: Board): Result {
    if (this.deleted()) return gone;
    const owner = typeof access === "string" ? access : linkMode + access.identity;
    const current = this.snapshot();
    if (current) {
      if (isLink(current.owner) !== isLink(owner) || !matchesGrant(current.owner, owner)) return denied;
      if (isLink(owner)) return { status: 200, board: storedBoard(current) };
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
      this.stamp();
    });
    return { status: 201, board };
  }

  read(access: EditorAccess): Result {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current) return typeof access === "string" ? denied : { status: 404, error: "Board not found." };
    if (!canEdit(current.owner, access)) return denied;
    return { status: 200, board: storedBoard(current) };
  }

  // Owner and revision, for routes that never need the document.
  private header() {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'board'").toArray().length
      ? sql.exec<{ owner: string; revision: number }>("SELECT owner, revision FROM board WHERE id = 1").toArray()[0] : undefined;
  }

  // Who else has this link board open, which revision is saved and which comments are newest. It stores nothing.
  presence(access: EditorAccess, beat: Beat) {
    if (this.deleted()) return gone;
    const current = this.header();
    if (!current) return { status: 404, error: "Board not found." };
    if (typeof access === "string" || !canEdit(current.owner, access)) return denied;
    return { status: 200, revision: current.revision, comments: this.discussions.version(),
      ...this.roster.beat(access.identity, beat, Date.now()) };
  }

  // Whoever can edit a link board can discuss it. A comment never changes the board, its revision or its edit time.
  comments(access: EditorAccess, request: CommentRequest) {
    if (this.deleted()) return gone;
    const current = this.header();
    if (!current) return { status: 404, error: "Board not found." };
    if (typeof access === "string" || !canEdit(current.owner, access)) return denied;
    return this.discussions.handle(access.identity, request, Date.now());
  }

  // One account's own MCP access to this link board. Without a scope it only reads. The caller has verified the identity.
  mcpAccess(identity: string, scope?: McpScope) {
    if (this.deleted()) return gone;
    const current = this.header();
    if (!current) return { status: 404 as const, error: "Board not found." };
    if (!isLink(current.owner)) return { ...denied, status: 403 as const };
    if (scope === "off") this.roster.dismissAgents(identity);
    const now = Date.now();
    return { status: 200 as const, ...(scope ? this.consents.set(identity, scope, now) : this.consents.read(identity, now)) };
  }

  // Runs in the same turn as the read or write it guards, so access that ended a moment ago can't be used.
  private refuseSession(owner: string, { identity }: McpSession, edit: boolean) {
    if (!isLink(owner)) return denied;
    const { scope } = this.consents.read(identity, Date.now());
    if (scope === "off") return { status: 403, error: "MCP access is off or has expired.", code: "MCP_ACCESS_REQUIRED" as const };
    if (edit && scope !== "edit") return { status: 403, error: "MCP access is read only.", code: "EDIT_ACCESS_REQUIRED" as const };
  }

  // A separate table works for rooms created before review links existed.
  setViewer(owner: string, viewer: string | null): Result {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current || !ownsPrivate(current.owner, owner)) return denied;

    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS viewer (id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL)");
    if (viewer) sql.exec("INSERT OR REPLACE INTO viewer VALUES (1, ?)", viewer);
    else sql.exec("DELETE FROM viewer");
    return { status: 200, board: storedBoard(current) };
  }

  private hasViewerGrant(grant: string) {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'viewer'").toArray().length) return false;
    const viewer = sql.exec<{ hash: string }>("SELECT hash FROM viewer WHERE id = 1").toArray()[0];
    return !!viewer && matchesGrant(viewer.hash, grant);
  }

  view(grant: string): Result {
    if (this.deleted()) return gone;
    const current = this.hasViewerGrant(grant) && this.snapshot();
    return current ? { status: 200, board: storedBoard(current) } : denied;
  }

  canReadGraph(grant: string) {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'board'").toArray().length) return false;
    const row = sql.exec<{ owner: string }>("SELECT owner FROM board WHERE id = 1").toArray()[0];
    return !!row && (ownsPrivate(row.owner, grant) || this.hasViewerGrant(grant));
  }

  graph(access: string | McpSession, section?: string) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current) return denied;
    if (typeof access === "string") {
      if (!ownsPrivate(current.owner, access) && !this.hasViewerGrant(access)) return denied;
    } else {
      const refused = this.refuseSession(current.owner, access, false);
      if (refused) return refused;
    }
    const board: Board = JSON.parse(current.document);
    if (section !== undefined && !board.nodes.some(node => node.id === section && node.type === "section")) {
      return { status: 404, error: "Section not found. Read the whole graph to select a current section ID." };
    }
    const graph = readGraph(board, section);
    this.attend(access, false);
    return { status: 200, graph };
  }

  private attend(access: string | McpSession, editing: boolean) {
    if (typeof access !== "string") this.roster.attend(access.identity, access.agent, editing, Date.now());
  }

  private agentReceipts() {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS agent_receipts (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, revision INTEGER NOT NULL, response TEXT NOT NULL)");
    return sql;
  }

  audit(grant: string) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current || !ownsPrivate(current.owner, grant)) return denied;
    const records = this.agentReceipts().exec<{ response: string }>(
      "SELECT response FROM agent_receipts ORDER BY revision DESC LIMIT 64",
    ).toArray().map(({ response }) => {
      const { boardId, revision, requestId, actor, createdIds } = JSON.parse(response) as AgentAcknowledgment;
      return { boardId, revision, requestId, actor, createdIds };
    });
    return { status: 200, records };
  }

  // A private board needs its owner and an independent review grant. A link board needs the account's own edit access.
  agent(access: string | McpSession, reviewGrant: string | undefined, batch: AgentBatch, fingerprint: string) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current) return denied;
    if (typeof access === "string") {
      if (!ownsPrivate(current.owner, access)) return denied;
      if (!reviewGrant || reviewGrant === access || !this.hasViewerGrant(reviewGrant)) {
        return { status: 403, error: "Review grant is invalid or revoked. Ask the owner for an active review link." };
      }
    } else {
      const refused = this.refuseSession(current.owner, access, true);
      if (refused) return refused;
    }
    const sql = this.ctx.storage.sql;
    const receipt = sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'agent_receipts'").toArray().length
      ? sql.exec<{ fingerprint: string; response: string }>(
        "SELECT fingerprint, response FROM agent_receipts WHERE id = ?", batch.requestId,
      ).toArray()[0] : undefined;
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) return { status: 409, error: "Request ID already used for a different batch. Keep retries identical or use a new ID." };
      const response = JSON.parse(receipt.response) as AgentAcknowledgment;
      this.attend(access, !batch.preview);
      return { status: 200, ...response, preview: batch.preview, replayed: true };
    }
    if (batch.baseRevision !== current.revision) {
      return { status: 409, error: "Stale revision. Read the latest graph, reconcile human changes and preview a new request.", revision: current.revision };
    }
    let board: Board;
    try {
      board = applyBatch(JSON.parse(current.document), batch);
    } catch (error) {
      return { status: 400, error: error instanceof Error ? error.message : "Invalid edits." };
    }
    const document = JSON.stringify(board);
    if (new TextEncoder().encode(document).byteLength > 1024 * 1024) {
      return { status: 413, error: "Result exceeds 1 MiB. Reduce the board or keep a portable local copy." };
    }
    for (const id of imageIds(board)) if (!this.hasImage(id)) return missing;
    const response = agentResult(board, batch);
    if (batch.preview) {
      this.attend(access, false);
      return { status: 200, ...response, replayed: false };
    }
    // Synchronous validation, revision check, document and attributed receipt share one turn.
    this.ctx.storage.transactionSync(() => {
      this.agentReceipts();
      this.stamp();
      sql.exec("UPDATE board SET document = ?, revision = ? WHERE id = 1", document, board.revision);
      sql.exec("INSERT INTO agent_receipts VALUES (?, ?, ?, ?)", batch.requestId, fingerprint, board.revision, JSON.stringify(response));
      sql.exec("DELETE FROM agent_receipts WHERE id IN (SELECT id FROM agent_receipts ORDER BY revision DESC LIMIT -1 OFFSET 64)");
    });
    this.followComments(current, board);
    this.attend(access, true);
    return { status: 200, ...response, replayed: false };
  }

  private hasImage(id: string) {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'images'").toArray().length > 0 &&
      sql.exec("SELECT 1 FROM images WHERE id = ? AND part = 0", id).toArray().length > 0;
  }

  putImage(access: EditorAccess, id: string, bytes: ArrayBuffer) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current || !canEdit(current.owner, access)) return denied;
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

  image(access: EditorAccess, id: string) {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current) return denied;
    if (!canEdit(current.owner, access)) {
      if (typeof access !== "string") return denied;
      const review = this.view(access);
      if (!("board" in review) || !imageIds(review.board).has(id)) return denied;
    }
    if (!this.hasImage(id)) return { status: 404, error: "Image unavailable." };
    const parts = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>(
      "SELECT data FROM images WHERE id = ? ORDER BY part", id,
    ).toArray();
    return { status: 200, bytes: new Blob(parts.map(part => part.data)) };
  }

  save(access: EditorAccess, board: Board, baseRevision: number, requestId: string, fingerprint: string): Result {
    if (this.deleted()) return gone;
    const current = this.snapshot();
    if (!current || !canEdit(current.owner, access)) return denied;

    const sql = this.ctx.storage.sql;
    const receipt = sql.exec<{ fingerprint: string }>(
      "SELECT fingerprint FROM receipts WHERE id = ?", requestId,
    ).toArray()[0];
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) return conflict;
      return { status: 200, board: isLink(current.owner) ? storedBoard(current) : board };
    }
    if (baseRevision !== current.revision || board.revision <= baseRevision) return conflict;

    for (const id of imageIds(board)) if (!this.hasImage(id)) return missing;

    // No awaits between the revision check and the commit. Snapshot and receipt succeed together.
    this.ctx.storage.transactionSync(() => {
      this.stamp();
      sql.exec("UPDATE board SET document = ?, revision = ? WHERE id = 1", JSON.stringify(board), board.revision);
      sql.exec("INSERT INTO receipts VALUES (?, ?, ?)", requestId, fingerprint, board.revision);
      sql.exec("DELETE FROM receipts WHERE id IN (SELECT id FROM receipts ORDER BY revision DESC LIMIT -1 OFFSET 64)");
    });
    this.followComments(current, board);
    return { status: 200, board };
  }

  // The save is done. A problem with the comments must not turn it into a failure.
  private followComments(before: Snapshot, after: Board) {
    try { this.discussions.follow(() => JSON.parse(before.document), after); } catch { /* Pins keep their older place. */ }
  }
}
