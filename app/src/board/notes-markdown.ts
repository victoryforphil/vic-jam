import { insertNewlineKeepIndent } from "@codemirror/commands";
import { defineLanguageFacet, ensureSyntaxTree, Language, languageDataProp, syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState, type ChangeSpec, type StateCommand, type Transaction } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";
import { GFM, parser } from "@lezer/markdown";
import { safeLink } from "./model.ts";

// The Markdown source is the document. Commands insert or remove characters and nothing
// reserializes, so everything the author didn't touch keeps its exact bytes.
const data = defineLanguageFacet();
export const markdown = new Language(
  data, parser.configure([GFM, { props: [languageDataProp.add({ Document: data })] }]), [], "markdown",
);

/** Preserve the file's own line endings. Stray carriage returns in mixed files stay in the text. */
export function lineBreak(source: string) {
  return source.includes("\r\n") && !/(^|[^\r])\n|\r(?!\n)/.test(source) ? "\r\n" : "\n";
}

/** Only plain web links open. Everything else stays in the source untouched. */
export function webLink(value: string): string | undefined {
  if (safeLink(value) && !/[\p{Cc}\p{Cf}]/u.test(value)) return new URL(value).href;
}

function treeOf(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state);
}

function enclosing(state: EditorState, at: number, test: (name: string) => boolean, tree = treeOf(state)) {
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(at, side); node; node = node.parent) {
      if (test(node.name)) return node;
    }
  }
}

// `[text][name]` points at a `[name]: url` line elsewhere in the document. The first one wins.
function reference(state: EditorState, link: SyntaxNode) {
  const label = link.getChild("LinkLabel");
  if (!label) return;
  const name = (node: { from: number; to: number }) => state.sliceDoc(node.from, node.to).replace(/\s+/g, " ").toLowerCase();
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    const target = node.name === "LinkReference" && node.getChild("LinkLabel");
    if (target && name(target) === name(label)) return node.getChild("URL");
  }
}

/** Resolve `<url>`, `[text](url)`, `[text][name]` and bare links. Relative targets are returned as written. */
export function linkTarget(state: EditorState, node: SyntaxNode) {
  const url = node.name === "URL" ? node : node.getChild("URL") ?? reference(state, node);
  if (!url) return;
  const raw = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, "");
  return /^www\./i.test(raw) ? "https://" + raw : raw;
}

export function linkAt(state: EditorState, at: number) {
  const node = enclosing(state, at, name => name === "Link" || name === "Autolink" || name === "URL", syntaxTree(state));
  // The URL inside a full link resolves first. Its parent still names the same target.
  return node && linkTarget(state, node);
}

const inline = {
  Bold: { node: "StrongEmphasis", mark: "**" },
  Italic: { node: "Emphasis", mark: "*" },
  Strikethrough: { node: "Strikethrough", mark: "~~" },
  Code: { node: "InlineCode", mark: "`" },
} as const;
export type InlineFormat = keyof typeof inline;

const prefix = /^(\s*(?:>[ \t]?)*\s*)(?:([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?|#{1,6}[ \t]+)?/;

function apply(state: EditorState, changes: ChangeSpec, dispatch: (tr: Transaction) => void, userEvent = "input") {
  dispatch(state.update({ changes, scrollIntoView: true, userEvent }));
  return true;
}

// Wrap each line on its own. Markdown emphasis cannot span blocks or swallow list markers.
export function toggleInline(format: InlineFormat): StateCommand {
  const { node: name, mark } = inline[format];
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const tree = treeOf(state);
    dispatch(state.update(state.changeByRange(range => {
      const inside = enclosing(state, range.from, item => item === name, tree);
      if (inside && inside.from <= range.from && inside.to >= range.to) {
        const open = inside.firstChild!, close = inside.lastChild!;
        // At the end of a run, stop formatting what comes next instead of clearing the run.
        if (range.empty && range.head === close.from) return { range: EditorSelection.cursor(close.to) };
        const changes = [{ from: open.from, to: open.to }, { from: close.from, to: close.to }];
        return { changes, range: range.map(state.changes(changes)) };
      }
      const around = range.empty ? state.wordAt(range.head) : null;
      const word = around && around.from < range.head && around.to > range.head ? around : null;
      if (range.empty && !word) {
        const from = range.head - mark.length, to = range.head + mark.length;
        if (from >= 0 && state.sliceDoc(from, to) === mark + mark) {
          return { changes: { from, to }, range: EditorSelection.cursor(from) };
        }
        return { changes: { from: range.head, insert: mark + mark }, range: EditorSelection.cursor(range.head + mark.length) };
      }
      const span = word ?? range;
      const changes = [];
      for (let at = span.from; at <= span.to;) {
        const line = state.doc.lineAt(at);
        const start = Math.max(span.from, line.from + prefix.exec(line.text)![0].length);
        const text = state.sliceDoc(start, Math.min(span.to, line.to));
        if (text.trim()) {
          changes.push({ from: start + text.length - text.trimStart().length, insert: mark });
          changes.push({ from: start + text.trimEnd().length, insert: mark });
        }
        at = line.to + 1;
      }
      // Keep the caret or the words selected, without the new marks.
      const set = state.changes(changes);
      return { changes, range: range.empty ? EditorSelection.cursor(set.mapPos(range.head))
        : EditorSelection.range(set.mapPos(range.anchor, range.anchor <= range.head ? 1 : -1), set.mapPos(range.head, range.anchor <= range.head ? -1 : 1)) };
    }), { scrollIntoView: true, userEvent: "input" }));
    return true;
  };
}

export const insertLink: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const { main } = state.selection;
  const { from, to } = main.empty ? state.wordAt(main.head) ?? main : main;
  const text = state.sliceDoc(from, to);
  const target = webLink(text);
  const insert = target ? `[](${text})` : `[${text}](https://)`;
  // Select whichever half still needs typing.
  const at = from + 1;
  const selection = target || !text ? EditorSelection.cursor(at) : EditorSelection.range(from + text.length + 3, from + insert.length - 1);
  dispatch(state.update({ changes: { from, to, insert }, selection, scrollIntoView: true, userEvent: "input" }));
  return true;
};

function selectedLines(state: EditorState) {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let number = state.doc.lineAt(range.from).number; number <= last; number++) lines.add(number);
  }
  const all = [...lines].map(number => state.doc.line(number));
  return all.length > 1 ? all.filter(line => line.text.trim()) : all;
}

/** Pass 0 to cycle through body text and the first three levels. */
export function setHeading(level: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = selectedLines(state);
    const current = /^\s{0,3}(#{1,6})[ \t]/.exec(lines[0]?.text ?? "")?.[1].length ?? 0;
    const next = level ? current === level ? 0 : level : (current + 1) % 4;
    return apply(state, lines.map(line => {
      const old = /^\s{0,3}#{1,6}[ \t]+/.exec(line.text)?.[0].length ?? 0;
      return { from: line.from, to: line.from + old, insert: next ? "#".repeat(next) + " " : "" };
    }), dispatch);
  };
}

export type ListFormat = "Bullets" | "Numbers" | "Tasks";

function listKind(text: string): ListFormat | undefined {
  const [, , marker, , task] = prefix.exec(text)!;
  return !marker ? undefined : task ? "Tasks" : /\d/.test(marker) ? "Numbers" : "Bullets";
}

export function toggleList(kind: ListFormat): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = selectedLines(state);
    const remove = lines.every(line => listKind(line.text) === kind);
    const changes = lines.map((line, index) => {
      const [all, lead] = prefix.exec(line.text)!;
      const insert = remove ? "" : kind === "Bullets" ? "- " : kind === "Tasks" ? "- [ ] " : `${index + 1}. `;
      return { from: line.from + lead.length, to: line.from + all.length, insert };
    });
    const set = state.changes(changes);
    dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true, userEvent: "input" }));
    return true;
  };
}

export const toggleQuote: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state);
  const remove = lines.every(line => /^\s{0,3}>/.test(line.text));
  const set = state.changes(lines.map(line => remove
    ? { from: line.from, to: line.from + /^\s{0,3}>[ \t]?/.exec(line.text)![0].length }
    : { from: line.from, insert: "> " }));
  dispatch(state.update({ changes: set, selection: state.selection.map(set, 1), scrollIntoView: true, userEvent: "input" }));
  return true;
};

// Blocks need a blank line above and below to stay separate from neighboring paragraphs.
function insertBlock(state: EditorState, dispatch: (tr: Transaction) => void, from: number, to: number, block: string, select: number, length = 0) {
  const nl = state.lineBreak;
  const above = state.doc.lineAt(from), below = state.doc.lineAt(to);
  const before = above.number > 1 && state.doc.line(above.number - 1).text.trim() ? nl : "";
  const after = below.number < state.doc.lines && state.doc.line(below.number + 1).text.trim() ? nl : "";
  const insert = state.toText(before + block.replace(/\n/g, nl) + after);
  const start = from + (before ? 1 : 0) + select;
  dispatch(state.update({
    changes: { from, to, insert }, selection: EditorSelection.range(start, start + length), scrollIntoView: true, userEvent: "input",
  }));
  return true;
}

export const insertCodeBlock: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const first = state.doc.lineAt(state.selection.main.from), last = state.doc.lineAt(state.selection.main.to);
  const text = state.doc.sliceString(first.from, last.to, "\n");
  // A longer fence keeps any fences inside the selection literal.
  const fence = "`".repeat(Math.max(3, ...Array.from(text.matchAll(/`{3,}/g), match => match[0].length + 1)));
  return insertBlock(state, dispatch, first.from, last.to, `${fence}\n${text}\n${fence}`, fence.length + 1 + text.length);
};

export const insertTable: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const line = state.doc.lineAt(state.selection.main.head);
  const table = "| Column | Notes |\n| --- | --- |\n|  |  |";
  if (!line.text.trim()) return insertBlock(state, dispatch, line.from, line.to, table, 2, 6);
  const nl = state.lineBreak;
  dispatch(state.update({
    changes: { from: line.to, insert: state.toText(nl + nl + table.replace(/\n/g, nl)) },
    selection: EditorSelection.range(line.to + 4, line.to + 10), scrollIntoView: true, userEvent: "input",
  }));
  return true;
};

const isCode = (name: string) => name === "FencedCode" || name === "CodeBlock" || name === "HTMLBlock";

// Enter continues lists and quotes. A second Enter on an empty item leaves it.
export const newline: StateCommand = target => {
  const { state, dispatch } = target;
  const { main } = state.selection;
  if (state.readOnly) return false;
  const line = state.doc.lineAt(main.from);
  const [all, lead, marker, gap, task] = prefix.exec(line.text)!;
  const continues = (marker || lead.includes(">")) && main.from >= line.from + all.length;
  if (state.selection.ranges.length > 1 || !continues || enclosing(state, main.from, isCode)) return insertNewlineKeepIndent(target);
  if (main.empty && !line.text.slice(all.length).trim()) {
    // Step out one level at a time: the marker first, then the innermost quote.
    const kept = marker ? lead.replace(/[ \t]+$/, lead.includes(">") ? " " : "") : lead.replace(/>[ \t]*$/, "");
    return apply(state, { from: line.from, to: line.to, insert: kept }, dispatch, "delete");
  }
  if (!marker) {
    dispatch(state.update(state.replaceSelection(state.toText(state.lineBreak + lead)), { scrollIntoView: true, userEvent: "input" }));
    return true;
  }
  const digits = /^\d+/.exec(marker)?.[0];
  const changes: ChangeSpec[] = [];
  let next = marker;
  if (digits) {
    let number = Number(digits) + 1;
    let item = enclosing(state, line.from + lead.length, name => name === "ListItem")?.nextSibling;
    const follower = item && /^\d+/.exec(state.sliceDoc(item.from, item.from + 10))?.[0];
    // A list numbered 1, 1, 1 is a deliberate style. Otherwise shift the items below.
    if (follower && Number(follower) === Number(digits)) number--;
    else for (let expected = number; item; item = item.nextSibling, expected++) {
      const text = /^\d+/.exec(state.sliceDoc(item.from, item.from + 10))?.[0];
      if (Number(text) !== expected) break;
      changes.push({ from: item.from, to: item.from + text!.length, insert: String(expected + 1) });
    }
    next = number + marker.slice(digits.length);
  }
  const insert = state.toText(state.lineBreak + lead + next + gap + (task ? "[ ] " : ""));
  changes.unshift({ from: main.from, to: main.to, insert });
  dispatch(state.update({
    changes, selection: EditorSelection.cursor(main.from + insert.length), scrollIntoView: true, userEvent: "input",
  }));
  return true;
};

// Tab nests list items with everything below them. Elsewhere it moves focus as usual.
export function nest(out: boolean): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const tree = treeOf(state);
    const lines = new Set<number>();
    let step = 2;
    for (const line of selectedLines(state)) {
      const [, lead, marker, gap] = prefix.exec(line.text)!;
      if (!marker || enclosing(state, line.from + lead.length, isCode, tree)) continue;
      const item = enclosing(state, line.from + lead.length, name => name === "ListItem", tree);
      const last = state.doc.lineAt(item?.to ?? line.to).number;
      step = Math.max(2, marker.length + Math.min(gap.length, 4));
      for (let number = line.number; number <= last; number++) lines.add(number);
    }
    if (!lines.size) return false;
    const changes = [];
    for (const number of lines) {
      const line = state.doc.line(number);
      if (!line.text.trim()) continue;
      const at = line.from + /^(?:\s{0,3}>[ \t]?)*/.exec(line.text)![0].length;
      const spaces = /^(?:\t| {0,4})/.exec(state.sliceDoc(at, line.to))![0];
      changes.push(out ? { from: at, to: at + (spaces === "\t" ? 1 : Math.min(step, spaces.length)) } : { from: at, insert: " ".repeat(step) });
    }
    return apply(state, changes, dispatch, out ? "delete.dedent" : "input.indent");
  };
}

/** Flip `[ ]` and `[x]` at a task marker, in place. */
export function taskChange(state: EditorState, at: number) {
  const marker = enclosing(state, at, name => name === "TaskMarker", syntaxTree(state));
  if (!marker) return;
  const done = /x/i.test(state.sliceDoc(marker.from, marker.to));
  return { from: marker.from + 1, to: marker.from + 2, insert: done ? " " : "x" };
}

export const toggleTask: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head);
  const [all, , , , task] = prefix.exec(line.text)!;
  if (state.readOnly || !task) return false;
  const change = taskChange(state, line.from + all.length - task.length + 1);
  return !!change && apply(state, change, dispatch);
};

export type Format = InlineFormat | ListFormat | "Heading" | "Quote" | "Code block" | "Table" | "Link";

export function activeFormats(state: EditorState): Set<Format> {
  const { from, to } = state.selection.main;
  const formats = new Set<Format>();
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(from, side); node; node = node.parent) {
      if (node.from > from || node.to < to) continue;
      const { name } = node;
      for (const key of Object.keys(inline) as InlineFormat[]) if (inline[key].node === name) formats.add(key);
      if (/^(ATX|Setext)Heading/.test(name)) formats.add("Heading");
      else if (name === "Blockquote") formats.add("Quote");
      else if (name === "FencedCode") formats.add("Code block");
      else if (name === "Table" || name === "Link") formats.add(name);
    }
  }
  const list = !formats.has("Code block") && listKind(state.doc.lineAt(from).text);
  if (list) formats.add(list);
  return formats;
}
