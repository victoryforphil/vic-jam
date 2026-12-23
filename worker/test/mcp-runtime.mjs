import { BoardRoom as Room } from "../src/index.ts";
export { default, NotionReader, UserLibrary } from "../src/index.ts";

// The fixture can end MCP access early without changing the Worker's clock.
export class BoardRoom extends Room {
  expireMcpAccess() {
    this.ctx.storage.sql.exec("UPDATE mcp_access SET expires = ?", Date.now());
  }
}
