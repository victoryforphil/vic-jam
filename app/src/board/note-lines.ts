// A floating note as lines of text for SVG and PNG. It reads Markdown with the same parser as the card on
// the board, so task state, list numbers, bullets, indent levels and quotes match what the board shows.
import type { Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";

export interface NoteLine {
  text: string;
  /** Distance from the text's left edge. */
  indent: number;
  /** Left edges of the quote bars beside this line. */
  quotes: number[];
  heading?: boolean;
  code?: boolean;
  /** Only the first line of a list item has one. It hangs left of `indent`. */
  marker?: { type: "bullet" | "number"; text: string } | { type: "task"; checked: boolean };
}

export const noteIndent = { list: 22, quote: 14 };
const options = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };
// The same depth as the card. Imported files can nest quotes and lists without end.
const maxDepth = 24;

// Every source line stays a line of the picture, whether the break is hard or soft.
function inline(node: Nodes): string {
  switch (node.type) {
    case "text": return node.value;
    case "break": return "\n";
    case "image": case "imageReference": return node.alt ? `Image: ${node.alt}` : "Image";
    case "footnoteReference": return `[${node.label ?? node.identifier}]`;
    default: return "children" in node ? node.children.map(inline).join("") : "value" in node ? node.value : "";
  }
}

export function noteLines(source: string): NoteLine[] {
  const lines: NoteLine[] = [];
  type Place = { indent: number; quotes: number[]; level: number };

  function add(text: string, { indent, quotes }: Place, extra?: Partial<NoteLine>) {
    for (const value of text.split(/\r\n?|\n/)) lines.push({ text: value, indent, quotes, ...extra });
  }

  function walk(node: Nodes, place: Place, depth: number) {
    if (depth >= maxDepth) return add(toString(node), place);
    switch (node.type) {
      case "paragraph": return add(inline(node), place);
      case "heading": return add(inline(node), place, { heading: true });
      case "code": return add(node.value, place, { code: true });
      case "html": return add(node.value, place);
      case "table":
        for (const row of node.children) add(`| ${row.children.map(cell => inline(cell)).join(" | ")} |`, place);
        return;
      case "blockquote": {
        const inside = { ...place, indent: place.indent + noteIndent.quote, quotes: [...place.quotes, place.indent] };
        for (const child of node.children) walk(child, inside, depth + 1);
        return;
      }
      case "list": {
        const inside = { ...place, indent: place.indent + noteIndent.list, level: place.level + 1 };
        node.children.forEach((item, index) => {
          const first = lines.length;
          for (const child of item.children) walk(child, inside, depth + 1);
          // An empty item, or one that starts with another list, keeps its marker on a line of its own.
          if (!lines[first] || lines[first].marker) lines.splice(first, 0, { text: "", indent: inside.indent, quotes: inside.quotes });
          lines[first].marker = typeof item.checked === "boolean" ? { type: "task", checked: item.checked }
            : node.ordered ? { type: "number", text: `${(node.start ?? 1) + index}.` }
              : { type: "bullet", text: place.level === 0 ? "•" : place.level === 1 ? "◦" : "▪" };
        });
        return;
      }
      case "footnoteDefinition": {
        const first = lines.length;
        for (const child of node.children) walk(child, place, depth + 1);
        if (lines[first]) lines[first].text = `[${node.label ?? node.identifier}] ${lines[first].text}`;
        return;
      }
      case "definition": case "thematicBreak": return;
      default:
        if ("children" in node) for (const child of node.children) walk(child, place, depth + 1);
    }
  }

  walk(fromMarkdown(source, options), { indent: 0, quotes: [], level: 0 }, 0);
  return lines;
}
