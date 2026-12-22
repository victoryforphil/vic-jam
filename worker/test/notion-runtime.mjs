import { NotionReader as Reader } from "../src/notion-session.ts";
export { default, BoardRoom } from "../src/index.ts";

// The fixture can age pending state without changing the Worker's clock or verifier.
export class NotionReader extends Reader {
  async expirePendingState() {
    const pending = await this.ctx.storage.get("oauth-state");
    if (!pending) throw new Error("Expected pending OAuth state");
    await this.ctx.storage.put("oauth-state", { ...pending, until: Date.now() - 1 });
  }
}
