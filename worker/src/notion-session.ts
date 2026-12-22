import { DurableObject } from "cloudflare:workers";
import { fields, notionId, notionRequest } from "./notion-content.ts";

export interface NotionSettings {
  NOTION_CLIENT_ID?: string;
  NOTION_CLIENT_SECRET?: string;
  NOTION_REDIRECT_URI?: string;
  NOTION_KEY?: string;
}

type Grant = { generation: string; workspace: string; user: string; access: string; refresh: string; expires: number };
type Pending = { nonce: string; until: number; used?: true };
const stateKey = "oauth-state", grantKey = "notion-grant";
export const sessionSeconds = 8 * 60 * 60;

async function exchange(env: NotionSettings, body: object) {
  const basic = btoa(`${env.NOTION_CLIENT_ID}:${env.NOTION_CLIENT_SECRET}`);
  const data = fields(await notionRequest("/oauth/token", "Basic " + basic, body));
  const workspace = notionId(data.workspace_id);
  const user = notionId(fields(fields(data.owner).user).id);
  if (!workspace || !user || fields(data.owner).type !== "user" || typeof data.access_token !== "string" ||
      !data.access_token || typeof data.refresh_token !== "string" || !data.refresh_token) throw new Error("Invalid OAuth response.");
  return { workspace, user, access: data.access_token, refresh: data.refresh_token };
}

// This object is named by the verified Vic Jam principal. There is no public RPC or fetch surface.
export class NotionReader extends DurableObject<NotionSettings> {
  private refreshing?: Promise<Grant | undefined>;

  async begin(nonce: string) {
    const until = Date.now() + 5 * 60_000;
    await this.ctx.storage.put(stateKey, { nonce, until } satisfies Pending);
  }

  async finish(nonce: string, code: string | null) {
    const used = await this.ctx.storage.transaction(async transaction => {
      const pending = await transaction.get<Pending>(stateKey);
      if (!pending || pending.nonce !== nonce || pending.used || pending.until < Date.now()) return false;
      await transaction.put(stateKey, { ...pending, used: true } satisfies Pending);
      return true;
    });
    if (!used || !code) return;
    const token = await exchange(this.env, { grant_type: "authorization_code", code, redirect_uri: this.env.NOTION_REDIRECT_URI });
    return this.ctx.storage.transaction(async transaction => {
      const pending = await transaction.get<Pending>(stateKey);
      if (!pending?.used || pending.nonce !== nonce || pending.until < Date.now()) return;
      const generation = crypto.randomUUID();
      await transaction.put(grantKey, { ...token, generation, expires: Date.now() + sessionSeconds * 1000 } satisfies Grant);
      await transaction.delete(stateKey);
      return generation;
    });
  }

  async disconnect() {
    await this.ctx.storage.delete([stateKey, grantKey]);
  }

  async grant(generation: string) {
    const grant = await this.ctx.storage.get<Grant>(grantKey);
    return grant?.generation === generation && grant.expires > Date.now() ? grant : undefined;
  }

  async refresh(generation: string, previous: string) {
    const grant = await this.grant(generation);
    if (!grant || grant.access !== previous) return grant;
    if (this.refreshing) {
      await this.refreshing;
      return this.grant(generation);
    }
    this.refreshing = this.rotate(grant);
    try { return await this.refreshing; }
    finally { this.refreshing = undefined; }
  }

  private async rotate(grant: Grant) {
    const token = await exchange(this.env, { grant_type: "refresh_token", refresh_token: grant.refresh });
    if (token.workspace !== grant.workspace || token.user !== grant.user) return;
    return this.ctx.storage.transaction(async transaction => {
      const current = await transaction.get<Grant>(grantKey);
      if (!current || current.generation !== grant.generation || current.expires <= Date.now()) return;
      const next = { ...current, ...token };
      await transaction.put(grantKey, next);
      return next;
    });
  }
}
