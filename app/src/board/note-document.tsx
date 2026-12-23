// Read-only Markdown for a floating note on the board. It builds React elements from the parsed document,
// so nothing in a note becomes markup. Raw HTML shows as text, and images show their description only.
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Definition, Nodes, Root, Table } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";
import { memo, type ReactNode } from "react";
import { notesWebLink } from "./notes-blocks-markdown";

const options = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };
// The panel opens documents of any length. The card draws enough to read and scroll.
const maxCharacters = 100_000;
const maxDepth = 24;

type Render = { links: Map<string, string>; onError: (message: string) => void };

function open(url: string, onError: Render["onError"]) {
  if (isTauri()) void invoke("open_source", { url }).catch(() => onError("Could not open the link in your browser."));
  else window.open(url, "_blank", "noopener,noreferrer");
}

function link(url: string | undefined, content: ReactNode, key: number, { onError }: Render) {
  if (!url || !notesWebLink(url)) return <span key={key}>{content}</span>;
  return <a key={key} href={url} title={url} target="_blank" rel="noopener noreferrer" draggable={false}
    // A press on a link opens it. It never starts a drag or opens the note behind it.
    onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onClick={event => { event.preventDefault(); open(url, onError); }}>{content}</a>;
}

function table(node: Table, key: number, depth: number, render: Render) {
  const [head, ...rows] = node.children;
  const cells = (row: typeof head, Cell: "th" | "td") => row.children.map((cell, c) =>
    <Cell key={c} style={{ textAlign: node.align?.[c] ?? undefined }}>{children(cell, depth, render)}</Cell>);
  return <table key={key}><thead><tr>{cells(head, "th")}</tr></thead>
    <tbody>{rows.map((row, r) => <tr key={r}>{cells(row, "td")}</tr>)}</tbody></table>;
}

function children(node: Nodes, depth: number, render: Render): ReactNode {
  if (!("children" in node)) return null;
  // Imported files can nest quotes and lists without end.
  if (depth >= maxDepth) return toString(node);
  return node.children.map((child, key) => element(child, key, depth + 1, render));
}

function element(node: Nodes, key: number, depth: number, render: Render): ReactNode {
  const inside = () => children(node, depth, render);
  switch (node.type) {
    case "text": return node.value;
    case "paragraph": return <p key={key}>{inside()}</p>;
    case "heading": {
      // The board has headings of its own, so the card keeps the level without joining the page outline.
      return <div key={key} role="heading" aria-level={node.depth} className={`note-heading note-heading-${node.depth}`}>{inside()}</div>;
    }
    case "strong": return <strong key={key}>{inside()}</strong>;
    case "emphasis": return <em key={key}>{inside()}</em>;
    case "delete": return <del key={key}>{inside()}</del>;
    case "inlineCode": return <code key={key}>{node.value}</code>;
    case "code": return <pre key={key}><code>{node.value}</code></pre>;
    case "html": return <code key={key} className="note-raw">{node.value}</code>;
    case "break": return <br key={key} />;
    case "thematicBreak": return <hr key={key} />;
    case "blockquote": return <blockquote key={key}>{inside()}</blockquote>;
    case "list": return node.ordered ? <ol key={key} start={node.start ?? 1}>{inside()}</ol> : <ul key={key}>{inside()}</ul>;
    case "listItem": return typeof node.checked === "boolean"
      ? <li key={key} className="note-task" data-checked={node.checked || undefined}>
        <span className="note-check" role="img" aria-label={node.checked ? "Done" : "To do"} />{inside()}</li>
      : <li key={key}>{inside()}</li>;
    case "table": return table(node, key, depth, render);
    case "link": return link(node.url, inside(), key, render);
    case "linkReference": return link(render.links.get(node.identifier), inside(), key, render);
    case "image": case "imageReference": return <span key={key} className="note-raw">{node.alt ? `Image: ${node.alt}` : "Image"}</span>;
    case "footnoteReference": return <sup key={key}>{node.label ?? node.identifier}</sup>;
    case "footnoteDefinition": return <div key={key} className="note-footnote"><sup>{node.label ?? node.identifier}</sup>{inside()}</div>;
    default: return null;
  }
}

function definitions(tree: Root) {
  const links = new Map<string, string>();
  for (const node of tree.children) {
    const { type, identifier, url } = node as Definition;
    if (type === "definition" && !links.has(identifier)) links.set(identifier, url);
  }
  return links;
}

export const NoteDocument = memo(function NoteDocument({ source, onError }: { source: string; onError: (message: string) => void }) {
  const tree = fromMarkdown(source.slice(0, maxCharacters), options);
  return <div className="note-document">
    {children(tree, 0, { links: definitions(tree), onError })}
    {source.length > maxCharacters && <p className="note-more">Open the note to read the rest.</p>}
  </div>;
});
