import { zipSync } from "fflate";
import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";
import type { Nodes } from "mdast";
import { safeLink, type Board, type BoardNode } from "./model.ts";
import { fitsPng, rasterizePng, sectionPicture } from "./png-export.ts";
import { exportSvg, sectionExportFrame, svgLabel } from "./svg-export.ts";
import { languageNames } from "./code.ts";
import { tableMarkdown } from "./table.ts";
import { subtree } from "./sections.ts";

const encoder = new TextEncoder();
const markdownSyntax = [gfm()];
const markdownTree = [gfmFromMarkdown()];
const deviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const secretParameter = /^(?:[a-z]+[_.-])*(?:token|key|auth|authorization|password|secret|credential|signature|sig)$/i;
const reviewGrant = /(?:#|%23)view(?:=|%3d)[\w-]{1,128}\.[0-9a-f]{64}/i;
const inertHtml = /^(?:\s|<\/?details>|<summary>[^<>]*<\/summary>|<br\s*\/?>)+$/i;

function stemFor(label: string) {
  const stem = svgLabel(label.normalize("NFKD")).replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 48).replace(/-$/, "") || "section";
  return deviceName.test(stem) ? `section-${stem}` : stem;
}

// Reserve the unsuffixed names first, even when a section was literally named "Plan 2".
export function bundleStem(board: Board, sectionId: string) {
  const sections = board.nodes.filter(node => node.type === "section");
  const stems = sections.map(node => stemFor(node.label));
  const reserved = new Set(stems);
  const suffixes = new Map<string, number>();
  for (const [index, section] of sections.entries()) {
    const base = stems[index];
    let suffix = suffixes.get(base) ?? 1;
    let stem = base;
    if (suffix > 1) {
      while (reserved.has(`${base}-${suffix}`)) suffix++;
      stem = `${base}-${suffix}`;
    }
    if (section.id === sectionId) return stem;
    suffixes.set(base, suffix + 1);
  }
  throw new Error("This section is no longer on the board.");
}

function validateMarkdown(markdown: string, stem: string) {
  const tree = fromMarkdown(markdown, { extensions: markdownSyntax, mdastExtensions: markdownTree });
  const slugger = new GithubSlugger();
  const anchors = new Set<string>();
  const destinations: { url: string; image: boolean }[] = [];
  const definitions = new Map<string, string>();
  const references: { id: string; image: boolean }[] = [];
  const pending: Nodes[] = [...tree.children].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "heading") anchors.add(slugger.slug(toString(node, { includeHtml: false })));
    if (node.type === "html" && !inertHtml.test(node.value)) {
      throw new Error("Use Markdown instead of HTML with attributes or embedded content.");
    }
    if (node.type === "link" || node.type === "image") destinations.push({ url: node.url, image: node.type === "image" });
    if (node.type === "linkReference" || node.type === "imageReference") references.push({ id: node.identifier, image: node.type === "imageReference" });
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if ("children" in node) {
      for (let index = node.children.length - 1; index >= 0; index--) pending.push(node.children[index]);
    }
  }

  for (const { id, image } of references) {
    const url = definitions.get(id);
    if (url !== undefined) destinations.push({ url, image });
  }
  for (const url of definitions.values()) destinations.push({ url, image: false });
  for (const { url, image } of destinations) {
    const sibling = url.replace(/^\.\//, "");
    if (sibling === `${stem}.png` || (!image && sibling === `${stem}.md`)) continue;
    if (image) throw new Error("A notes image is not included. Use the exported sibling PNG or remove the image from the notes.");
    if (url.startsWith("#")) {
      let anchor: string | undefined;
      try { anchor = decodeURIComponent(url.slice(1)); } catch { /* Malformed fragment. */ }
      if (anchor && anchors.has(anchor)) continue;
    }
    if (!safeLink(url) || /[\p{Cc}\p{Cf}]/u.test(url)) {
      throw new Error("Use public HTTP(S) links without credentials, a heading in these notes, or a file in this ZIP.");
    }
    const target = new URL(url);
    if (reviewGrant.test(target.hash) || [...target.searchParams.keys(), ...new URLSearchParams(target.hash.slice(1)).keys()]
      .some(key => secretParameter.test(key) || /^(?:apikey|x-(?:amz|goog)-)/i.test(key))) {
      throw new Error("Remove credential-bearing links before exporting.");
    }
  }
}

export function sectionMarkdown(stem: string, title: string, notes: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(stem)) throw new Error("Invalid export filename.");
  if (/[\0\ud800-\udfff]/u.test(notes) || notes.startsWith("\uFEFF")) {
    throw new Error("The notes contain characters that cannot be exported as portable Markdown.");
  }
  if (reviewGrant.test(notes)) {
    throw new Error("Remove private Vic Jam review links before exporting.");
  }
  const alt = (svgLabel(title).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim() || "Section")
    .replace(/[\\`*_{}\[\]()<>!&~|]/g, "\\$&");
  const newline = notes.includes("\r\n") && !/(^|[^\r])\n|\r(?!\n)/.test(notes) ? "\r\n" : "\n";
  const markdown = `![${alt}](./${stem}.png)${newline}${notes ? newline + notes : ""}`;
  if (markdown.length > 16 * 1024 * 1024) throw new Error("The Markdown is too large to export.");
  validateMarkdown(markdown, stem);
  return markdown;
}

const escapeMarkdown = (text: string) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()
  .replace(/[\\`*_{}\[\]()<>!&~|#]/g, "\\$&");

/** Notes, then each code panel in the section as a fenced block with its complete source. */
export function withCodePanels(notes: string, panels: readonly BoardNode[]) {
  return panels.reduce((text, panel) => {
    const source = panel.source ?? "";
    // A fence longer than any backtick run inside keeps the source from closing it.
    const fence = "`".repeat(Math.max(3, ...Array.from(source.matchAll(/`+/g), run => run[0].length + 1)));
    const title = escapeMarkdown(panel.label) || "Code";
    const info = panel.language === "plain" ? "text" : panel.language;
    const end = !source || source.endsWith("\n") ? "" : "\n";
    return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}## ${title} (${languageNames[panel.language!]})\n\n${fence}${info}\n${source}${end}${fence}\n`;
  }, notes);
}

/** Each table in the section as a pipe table with every cell. Line breaks in a cell become <br>. */
export function withTables(notes: string, tables: readonly BoardNode[]) {
  return tables.reduce((text, table) => {
    const title = escapeMarkdown(table.label) || "Table";
    return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}## ${title}\n\n${tableMarkdown(table.cells!, !!table.header)}`;
  }, notes);
}

/** Each floating note in the section, exactly as written, after a rule. Its first line is its title. */
export function withNotes(notes: string, floating: readonly BoardNode[]) {
  return floating.reduce((text, { notes: note }) => note?.trim()
    ? `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n---\n\n" : ""}${note}` : text, notes);
}

export async function sectionMarkdownBundle(board: Board, sectionId: string) {
  const section = board.nodes.find(node => node.id === sectionId && node.type === "section");
  if (!section) throw new Error("This section is no longer on the board.");
  const stem = bundleStem(board, sectionId);
  const members = subtree(board, sectionId);
  const source = withNotes(withTables(withCodePanels(section.notion ? "Notion page linked. Content isn’t included in this export." : section.notes ?? "",
    board.nodes.filter(node => node.type === "code" && members.has(node.id))),
    board.nodes.filter(node => node.type === "table" && members.has(node.id))),
    board.nodes.filter(node => node.type === "note" && members.has(node.id)));
  const markdown = encoder.encode(sectionMarkdown(stem, section.label, source));
  if (markdown.length > 16 * 1024 * 1024) throw new Error("The Markdown is too large to export.");
  const frame = sectionExportFrame(board, section);
  const width = Math.ceil(frame.width), height = Math.ceil(frame.height);
  if (!fitsPng(width, height)) throw new Error("This section is too large for a PNG. Resize the section before exporting.");
  const picture = sectionPicture(await exportSvg(board, sectionId), frame, 0, false);
  const url = URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" }));
  try {
    const png = await rasterizePng(url, width, height).catch(() => {
      throw new Error("Could not render the section PNG. Check its images or try a smaller section.");
    });
    // The PNG is already compressed. Store both entries at the archive root.
    const zip = zipSync({ [`${stem}.md`]: markdown, [`${stem}.png`]: new Uint8Array(await png.arrayBuffer()) }, { level: 0 });
    const bytes = zip.buffer instanceof ArrayBuffer ? zip.buffer : new Uint8Array(zip);
    return { name: `${stem}.zip`, contents: new Blob([bytes], { type: "application/zip" }) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
