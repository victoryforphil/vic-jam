import { notionPageId, notionSource, type NotionBlock, type NotionPage, type NotionRun } from "../../app/src/board/notion.ts";
import { payload } from "./http.ts";

export const notionApi = "https://api.notion.com/v1";
const version = "2026-12-01";
export const notionId = (value: unknown) => typeof value === "string" &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value)
  ? value.replaceAll("-", "").toLowerCase() : undefined;

export class NotionError extends Error {
  constructor(readonly status: number) { super("Notion request failed."); }
}

export async function notionRequest(path: string, authorization: string, body?: object) {
  const response = await fetch(notionApi + path, {
    method: body ? "POST" : "GET", body: body && JSON.stringify(body), redirect: "manual",
    headers: { Authorization: authorization, "Notion-Version": version, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new NotionError(response.status);
  }
  const bytes = await payload(response, 1024 * 1024);
  if (!bytes) throw new NotionError(503);
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

export function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

const marks = ["bold", "italic", "strikethrough", "underline", "code"] as const;
const supported = new Set([
  "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do",
  "toggle", "quote", "callout", "code", "divider", "table", "table_row", "column_list", "column",
]);
// Never recurse through blocks that can point to another page or a synced source.

function plain(runs: NotionRun[]) { return runs.map(run => run.text).join(""); }

export async function readNotionPage(page: string, token: string, includeBlocks: boolean): Promise<NotionPage> {
  const deadline = Date.now() + 10_000;
  const get = (path: string) => notionRequest(path, "Bearer " + token);
  async function pageDetails() {
    const data = fields(await get(`/pages/${page}`));
    if (data.object !== "page" || notionId(data.id) !== page || data.archived || data.in_trash) throw new NotionError(404);
    return data;
  }
  const data = await pageDetails();
  const titleProperty = Object.values(fields(data.properties)).map(fields).find(property => property.type === "title");
  let remaining = 160, requests = 18, characters = 60_000, limited = false, checkRoot = false;

  function runs(value: unknown): NotionRun[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap(entry => {
      const { annotations, href, mention, plain_text } = fields(entry);
      const related = fields(mention);
      const target = related.type === "page" || related.type === "database" ? related.type : undefined;
      const value = target ? `Notion ${target}` : plain_text;
      if (typeof value !== "string" || !value) return [];
      const clean = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(/https?:\/\/[^\s<>]+[?#][^\s<>]*/gi, "[link]");
      const text = clean.slice(0, Math.min(4000, characters));
      characters -= text.length;
      if (clean.length > text.length) limited = true;
      if (!text) return [];
      // Canonical Notion destinations only; never deliver upstream asset, signed, or arbitrary URLs.
      const id = target ? notionId(fields(related[target]).id) : typeof href === "string" ? notionPageId(href) : undefined;
      const styles = marks.filter(mark => fields(annotations)[mark] === true);
      return [{ text, ...(id && { href: notionSource(id) }), ...(styles.length && { marks: styles }) }];
    });
  }

  async function tree(parent: string, depth: number): Promise<NotionBlock[]> {
    const blocks: NotionBlock[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      if (depth > 7 || remaining <= 0 || requests-- <= 0 || Date.now() > deadline) { limited = true; break; }
      const query = new URLSearchParams({ page_size: String(Math.min(remaining, 35)) });
      if (cursor) query.set("start_cursor", cursor);
      let list;
      try {
        list = fields(await get(`/blocks/${parent}/children?${query}`));
      } catch (error) {
        // A grant or root permission loss invalidates the whole result, including its title.
        const status = error instanceof NotionError ? error.status : 503;
        const denied = status === 403 || status === 404;
        if (status === 401 || (depth === 0 && (denied || !blocks.length))) throw error;
        if (denied) checkRoot = true;
        limited = true;
        break;
      }
      if (!Array.isArray(list.results)) { limited = true; break; }
      for (const item of list.results) {
        if (remaining-- <= 0) { limited = true; break; }
        const raw = fields(item), id = notionId(raw.id);
        if (!id) { limited = true; continue; }
        const type = typeof raw.type === "string" && /^[a-z0-9_]{1,64}$/.test(raw.type) ? raw.type : "unknown";
        const value = fields(raw[type]);
        const reference = !supported.has(type) || !raw[type];
        const block: NotionBlock = { id, type, text: reference ? [] : runs(value.rich_text) };
        if (reference) block.reference = true;
        else {
          if (type === "table_row" && Array.isArray(value.cells)) block.cells = value.cells.slice(0, 40).map(runs);
          if (type === "table_row" && Array.isArray(value.cells) && value.cells.length > 40) limited = true;
          if (type === "to_do") block.checked = value.checked === true;
          if (raw.has_children === true) block.children = await tree(id, depth + 1);
        }
        blocks.push(block);
      }
      cursor = list.has_more && typeof list.next_cursor === "string" && list.next_cursor.length <= 256 &&
        !seen.has(list.next_cursor) ? list.next_cursor : undefined;
      if (list.has_more && !cursor) limited = true;
      if (cursor) seen.add(cursor);
    } while (cursor);
    return blocks;
  }

  const title = plain(runs(titleProperty?.title)).slice(0, 300);
  const blocks = includeBlocks ? await tree(page, 0) : [];
  if (checkRoot) {
    if (Date.now() > deadline) throw new NotionError(503);
    await pageDetails();
  }
  function* lines(items: NotionBlock[]): Generator<string> {
    for (const block of items) {
      const line = plain(block.text).replace(/\s+/g, " ").trim();
      if (line) yield line;
      if (block.children) yield* lines(block.children);
    }
  }
  const subtitle = lines(blocks).next().value?.slice(0, 120);
  const excerpt = [...lines(blocks)].join(" ").slice(0, 360) || undefined;
  return { page, title, subtitle, excerpt, blocks, limited };
}
