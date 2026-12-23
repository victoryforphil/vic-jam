export type McpScope = "off" | "read" | "edit";
/** One account's MCP access to one drawing. `expiresAt` is Unix milliseconds, or 0 when access is off. */
export type McpAccess = { scope: McpScope; expiresAt: number };
/** A verified MCP caller. `identity` is the Access identity digest and `agent` is the connector's own session ID. */
export type McpSession = { identity: string; agent: string };

export const mcpAccessTime = 24 * 60 * 60 * 1000;
export const maxMcpAccessBytes = 256;

const off: McpAccess = { scope: "off", expiresAt: 0 };

/** Unknown fields are refused, so nobody can send an account or an expiry time and expect it to count. */
export function readMcpScope(input: unknown): McpScope | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).join() !== "scope") return;
  const { scope } = input as { scope: unknown };
  return scope === "off" || scope === "read" || scope === "edit" ? scope : undefined;
}

/** Who allowed MCP on one drawing, by verified identity digest. One account's choice never counts for another. */
export class McpConsents {
  private storage: DurableObjectStorage;
  constructor(storage: DurableObjectStorage) { this.storage = storage; }

  read(identity: string, now: number): McpAccess {
    const sql = this.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'mcp_access'").toArray().length) return off;
    const row = sql.exec<{ scope: "read" | "edit"; expires: number }>(
      "SELECT scope, expires FROM mcp_access WHERE identity = ? AND expires > ?", identity, now,
    ).toArray()[0];
    return row ? { scope: row.scope, expiresAt: row.expires } : off;
  }

  /** Every change starts a new 24 hours. Expired rows go with it. */
  set(identity: string, scope: McpScope, now: number): McpAccess {
    this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      sql.exec("CREATE TABLE IF NOT EXISTS mcp_access (identity TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL)");
      sql.exec("DELETE FROM mcp_access WHERE identity = ? OR expires <= ?", identity, now);
      if (scope !== "off") sql.exec("INSERT INTO mcp_access VALUES (?, ?, ?)", identity, scope, now + mcpAccessTime);
    });
    return this.read(identity, now);
  }
}
