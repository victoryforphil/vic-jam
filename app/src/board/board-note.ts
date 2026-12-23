// A floating note: one Markdown document on the board, with three ways to show it.
// The Markdown in `notes` is the only copy of the text. The title always comes from its first line.
import type { BoardNode } from "./model.ts";

export const noteViews = ["icon", "title", "document"] as const;
export type NoteView = typeof noteViews[number];
export const noteViewNames: Record<NoteView, string> = { icon: "Icon", title: "Title", document: "Document" };

type Size = Pick<BoardNode, "width" | "height">;

export const noteSize = {
  icon: 40, titleHeight: 40, titleWidth: 240, minTitleWidth: 96,
  width: 360, height: 300, minWidth: 200, minHeight: 120,
};

/** The size a view can have. The icon is fixed, a title is one line, and a document has room to scroll. */
export function fitNote(view: NoteView, { width, height }: Size): Size {
  if (view === "icon") return { width: noteSize.icon, height: noteSize.icon };
  if (view === "title") return { width: Math.max(noteSize.minTitleWidth, width), height: noteSize.titleHeight };
  return { width: Math.max(noteSize.minWidth, width), height: Math.max(noteSize.minHeight, height) };
}

/** One patch for the switch, so it is one undo step. The document's size is kept while another view shows. */
export function noteViewPatch(node: BoardNode, view: NoteView): Partial<Omit<BoardNode, "id">> | undefined {
  if (node.type !== "note" || node.view === view) return;
  const document = node.view === "document" ? { width: node.width, height: node.height } : node.document;
  if (view === "document") return { view, document: undefined, ...fitNote(view, document ?? noteSize) };
  return { view, document, ...fitNote(view, { width: noteSize.titleWidth, height: noteSize.titleHeight }) };
}

const maxTitle = 160;
// Only the start of a long document can hold the title.
const titleSearch = 4096;

/** One line of Markdown as plain words. Link destinations and marks go. Empty for a rule or a code fence. */
export function plainLine(line: string) {
  if (/^\s*(?:[-*_=|:\s]+|(?:`{3,}|~{3,}).*)$/.test(line)) return "";
  return line
    .replace(/^\s*(?:(?:>|[-*+]|\d{1,9}[.)])\s+|>)*/, "").replace(/^\[[ xX]\]\s+/, "")
    .replace(/^#{1,6}(?:\s+|$)/, "").replace(/\s+#+\s*$/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<((?:https?:|mailto:)[^>\s]*)>/gi, "$1")
    .replace(/(\*\*|__|~~|`+)(.+?)\1/g, "$2").replace(/(^|[^\w*\\])\*([^*\s][^*]*)\*/g, "$1$2").replace(/(^|\W)_([^_\s][^_]*)_(?!\w)/g, "$1$2")
    .replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/[\x00-\x1f\x7f]/g, " ").trim();
}

/** The first line with words in it, without its Markdown marks. Empty when there is none. */
export function noteTitle(notes = "") {
  for (const line of notes.slice(0, titleSearch).split(/\r\n?|\n/)) {
    const text = plainLine(line);
    if (!text) continue;
    const letters = [...text];
    return letters.length > maxTitle ? letters.slice(0, maxTitle - 1).join("") + "…" : text;
  }
  return "";
}

/** What people and assistive technology call the note. */
export const noteName = (node: Pick<BoardNode, "notes">) => noteTitle(node.notes) || "Untitled note";

/** The item a note can be pinned to. A movable label stands for its shape. Notes cannot carry other notes. */
export function pinHost(nodes: BoardNode[], id: string) {
  const node = nodes.find(item => item.id === id);
  const host = node?.labelFor ? nodes.find(item => item.id === node.labelFor) : node;
  return host && host.type !== "note" ? host : undefined;
}
