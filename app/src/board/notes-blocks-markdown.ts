import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { safeLink } from "./model.ts";

const options = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };

export const notesWebLink = (url: string) => safeLink(url) && !/[\p{Cc}\p{Cf}]/u.test(url);

/** Keep raw HTML, embedded media and unsupported destinations in source view. */
export function blockMarkdown(source: string): string | undefined {
  const tree = fromMarkdown(source, options);
  const pending: Nodes[] = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "html" || node.type === "image" || node.type === "imageReference") return undefined;
    if ((node.type === "link" || node.type === "definition") && !notesWebLink(node.url)) return undefined;
    if ("children" in node) for (const child of node.children) pending.push(child);
  }
  // Ignore source offsets and delimiter spelling, not text, hard breaks, or code whitespace.
  return JSON.stringify(tree, (key, value) => key === "position" ? undefined : value);
}
