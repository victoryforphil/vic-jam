export const notionModes = ["title", "subtitle", "excerpt", "full"] as const;
export type NotionMode = typeof notionModes[number];
export const notionRef = /^n1\.eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0\.\.[\w-]{16}\.[\w-]{35,440}\.[\w-]{22}$/;
export const notionLeaseMs = 60_000;

const notionHost = /^(?:(?:[a-z0-9-]+\.)?notion\.site|(?:www\.|app\.)?notion\.so|app\.notion\.com)$/i;
const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const pageTail = new RegExp(`(?:^|-)(${uuid}|[a-f0-9]{32})$`, "i");

export function isNotionHost(url: URL) {
  return notionHost.test(url.hostname.replace(/\.$/, ""));
}

export function notionPageId(source: string) {
  if (source.length > 2048 || /[\s\\\p{Cc}\p{Cf}]/u.test(source)) return;
  if (!/^https:\/\//i.test(source) || !URL.canParse(source)) return;
  const url = new URL(source);
  if (!isNotionHost(url) || url.port || url.username || url.password) return;
  const path = url.pathname.replace(/\/$/, "");
  const last = path.slice(path.lastIndexOf("/") + 1);
  return pageTail.exec(last)?.[1].replaceAll("-", "").toLowerCase();
}

export function notionSource(page: string, block?: string) {
  return `https://www.notion.so/${page}${block ? `#${block}` : ""}`;
}

export interface NotionRun {
  text: string;
  marks?: ("bold" | "italic" | "strikethrough" | "underline" | "code")[];
  href?: string;
}

export interface NotionBlock {
  id: string;
  type: string;
  text: NotionRun[];
  children?: NotionBlock[];
  cells?: NotionRun[][];
  checked?: boolean;
  reference?: true;
}

export interface NotionPage {
  page: string;
  title: string;
  subtitle?: string;
  excerpt?: string;
  blocks: NotionBlock[];
  limited: boolean;
}

export type NotionStatus = "unconfigured" | "sign-in" | "connect" | "denied" | "unavailable";
