import { history } from "prosemirror-history";
import { Schema, type Mark, type Node } from "prosemirror-model";
import { EditorState, Selection, TextSelection } from "prosemirror-state";
import type { Label, LabelRun, RunStyle } from "./model.ts";
import { formatter, labelRuns, packLabel, runAttributes, runFontSize, type Format } from "./runs.ts";
import { lineAttributes, lineKinds, listNumbers, splitLines, structuredLabel, type LineKind, type TextBlock } from "./text-blocks.ts";

// Only recover styles from spans we rendered, never from pasted HTML.
const rendered = new WeakMap<HTMLElement, RunStyle>();

export function runSpan(style: RunStyle) {
  const span = document.createElement("span");
  for (const [key, value] of Object.entries(runAttributes(style))) {
    if (value !== undefined) span.setAttribute(key, String(value));
  }
  if (style.fontSize) span.style.fontSize = runFontSize(style.fontSize);
  rendered.set(span, style);
  return span;
}

const runMark = {
  attrs: { style: {} },
  toDOM: (mark: Mark) => runSpan(mark.attrs.style),
  parseDOM: [{ tag: "span", getAttrs: (span: HTMLElement) => {
    const style = rendered.get(span);
    return style ? { style } : false;
  } }],
};

// Labels are one inline document: newlines remain literal characters, not block nodes.
const flat = new Schema({
  nodes: { doc: { content: "text*", whitespace: "pre" }, text: {} },
  marks: { run: runMark },
});

// A standalone text box has a line node per "\n". The kind of a line is a heading, list item or quote.
export const lineNode = (kind: LineKind) => ({ kind: kind?.type ?? null, level: kind?.level ?? null, checked: kind?.checked ?? null });
const structured = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: {
      content: "text*", whitespace: "pre", attrs: { kind: { default: null }, level: { default: null }, checked: { default: null } },
      toDOM: node => {
        const { className, style, ...rest } = lineAttributes(kindOf(node.attrs));
        return ["div", { class: className, ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value != null)),
          ...(style && { style: Object.entries(style).map(([key, value]) => `${key}:${value}`).join(";") }) }, 0];
      },
    },
    text: {},
  },
  marks: { run: runMark },
});

export function kindOf(attrs: Record<string, unknown>): LineKind {
  return attrs.kind ? { type: attrs.kind, ...(attrs.level !== null && { level: attrs.level }),
    ...(attrs.checked !== null && { checked: attrs.checked }) } as LineKind : undefined;
}

export const isStructured = (state: EditorState) => state.schema === structured;

/** The whole content of the document, where a selection can begin and end. */
export function docBounds(doc: Node) {
  return { from: Selection.atStart(doc).from, to: Selection.atEnd(doc).to };
}

function marks(style: RunStyle, schema: Schema = flat) {
  return style.marks?.length || style.fontSize || style.typeface || style.code || style.href
    ? [schema.mark("run", { style })] : [];
}

function styleOf(set: readonly Mark[]): RunStyle {
  return set[0]?.attrs.style ?? {};
}

export function startLabel(label: Label & { blocks?: readonly TextBlock[] }, blocks = false) {
  const runs = labelRuns(label);
  const schema = blocks ? structured : flat;
  const doc = blocks
    ? (() => {
      const kinds = lineKinds(label.label, label.blocks);
      return structured.node("doc", null, splitLines(runs).map((line, index) => structured.node("line", lineNode(kinds[index]),
        line.map(({ text, ...style }) => structured.text(text, marks(style, structured))))));
    })()
    : flat.node("doc", null, runs.filter(run => run.text).map(({ text, ...style }) => flat.text(text, marks(style))));
  const { from, to } = docBounds(doc);
  return EditorState.create({
    doc, selection: TextSelection.create(doc, from, to), plugins: [history()],
    storedMarks: label.label ? null : marks({ marks: label.marks, typeface: label.typeface, fontSize: label.fontSize }, schema),
  });
}

export function finishLabel(state: EditorState): Label & { blocks?: TextBlock[] } {
  if (isStructured(state)) {
    const lines: LabelRun[][] = [], kinds: LineKind[] = [];
    state.doc.forEach(line => {
      const runs: LabelRun[] = [];
      line.forEach(node => runs.push({ text: node.text!, ...styleOf(node.marks) }));
      lines.push(runs);
      kinds.push(kindOf(line.attrs));
    });
    return structuredLabel(lines, kinds);
  }
  const runs: LabelRun[] = [];
  state.doc.forEach(node => runs.push({ text: node.textContent, ...styleOf(node.marks) }));
  if (!runs.length) runs.push({ text: "" });
  return packLabel(runs);
}

/** Marks for text that takes `format` on top of the marks it would otherwise have. */
export function formattedMarks(state: EditorState, base: readonly Mark[], format: Format) {
  const style = styleOf(base);
  return marks(formatter([style], format)(style), state.schema);
}

export function selectionStyles({ doc, selection, storedMarks }: EditorState) {
  if (selection.empty) return [styleOf(storedMarks ?? selection.$from.marks())];
  const styles: RunStyle[] = [];
  doc.nodesBetween(selection.from, selection.to, node => { if (node.isText) styles.push(styleOf(node.marks)); });
  return styles;
}

function linkBounds(doc: Node, at: number, href: string) {
  let from = at, to = at;
  while (from > 0) {
    const before = doc.resolve(from).nodeBefore;
    if (!before?.isText || styleOf(before.marks).href !== href) break;
    from -= before.nodeSize;
  }
  while (to < doc.content.size) {
    const after = doc.resolve(to).nodeAfter;
    if (!after?.isText || styleOf(after.marks).href !== href) break;
    to += after.nodeSize;
  }
  return { from, to };
}

export function formatSelection(state: EditorState, format: Format) {
  const { tr, doc, selection } = state;
  const styles = selectionStyles(state);
  const apply = formatter(styles, format);
  let { from, to } = selection;
  if (selection.empty) {
    const { href } = styles[0];
    if (typeof format === "object" && "href" in format && href) {
      ({ from, to } = linkBounds(doc, from, href));
    } else return tr.setStoredMarks(marks(apply(styles[0]), state.schema));
  }
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
    const [mark] = marks(apply(styleOf(node.marks)), state.schema);
    if (mark) tr.addMark(start, end, mark);
    else tr.removeMark(start, end, state.schema.marks.run);
  });
  return tr;
}

/** The lines of a text box as DOM, for measuring. Matches what the editor and the canvas render. */
export function lineElements(label: Label & { blocks?: readonly TextBlock[] }) {
  const kinds = lineKinds(label.label, label.blocks), numbers = listNumbers(kinds);
  return splitLines(label.runs ?? [{ text: label.label }]).map((runs, index) => {
    const { className, style, ...attributes } = lineAttributes(kinds[index], numbers[index]);
    const line = document.createElement("div");
    line.className = className;
    for (const [key, value] of Object.entries(attributes)) if (value !== undefined) line.setAttribute(key, String(value));
    for (const [key, value] of Object.entries(style ?? {})) line.style.setProperty(key, String(value));
    if (!runs.length) line.append(document.createElement("br"));
    for (const { text, ...run } of runs) {
      if (!label.runs) line.append(text);
      else {
        const span = runSpan(run);
        span.textContent = text;
        line.append(span);
      }
    }
    return line;
  });
}
