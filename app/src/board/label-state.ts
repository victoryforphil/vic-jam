import { history } from "prosemirror-history";
import { Schema, type Mark, type Node } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import type { Label, LabelRun, RunStyle } from "./model";
import { formatter, labelRuns, packLabel, runAttributes, type Format } from "./runs";

// Only recover styles from spans we rendered, never from pasted HTML.
const rendered = new WeakMap<HTMLElement, RunStyle>();

export function runSpan(style: RunStyle) {
  const span = document.createElement("span");
  for (const [key, value] of Object.entries(runAttributes(style))) {
    if (value !== undefined) span.setAttribute(key, String(value));
  }
  if (style.fontSize) span.style.fontSize = style.fontSize + "px";
  rendered.set(span, style);
  return span;
}

// One inline document: newlines remain literal characters, not block nodes.
const schema = new Schema({
  nodes: { doc: { content: "text*", whitespace: "pre" }, text: {} },
  marks: {
    run: {
      attrs: { style: {} },
      toDOM: mark => runSpan(mark.attrs.style),
      parseDOM: [{ tag: "span", getAttrs: span => {
        const style = rendered.get(span);
        return style ? { style } : false;
      } }],
    },
  },
});

function marks(style: RunStyle) {
  return style.marks?.length || style.fontSize || style.typeface || style.code || style.href
    ? [schema.mark("run", { style })] : [];
}

function styleOf(set: readonly Mark[]): RunStyle {
  return set[0]?.attrs.style ?? {};
}

export function startLabel(label: Label) {
  const runs = labelRuns(label);
  const doc = schema.node("doc", null, runs.filter(run => run.text).map(({ text, ...style }) =>
    schema.text(text, marks(style))));
  return EditorState.create({
    doc, selection: TextSelection.create(doc, 0, doc.content.size), plugins: [history()],
    storedMarks: label.label ? null : marks({ marks: label.marks, typeface: label.typeface, fontSize: label.fontSize }),
  });
}

export function finishLabel(state: EditorState) {
  const runs: LabelRun[] = [];
  state.doc.forEach(node => runs.push({ text: node.textContent, ...styleOf(node.marks) }));
  if (!runs.length) runs.push({ text: "" });
  return packLabel(runs);
}

export function selectionStyles({ doc, selection, storedMarks }: EditorState) {
  if (selection.empty) return [styleOf(storedMarks ?? selection.$from.marks())];
  const styles: RunStyle[] = [];
  doc.nodesBetween(selection.from, selection.to, node => { styles.push(styleOf(node.marks)); });
  return styles;
}

function linkBounds(doc: Node, at: number, href: string) {
  let from = at, to = at;
  while (from > 0) {
    const before = doc.resolve(from).nodeBefore!;
    if (styleOf(before.marks).href !== href) break;
    from -= before.nodeSize;
  }
  while (to < doc.content.size) {
    const after = doc.resolve(to).nodeAfter!;
    if (styleOf(after.marks).href !== href) break;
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
    } else return tr.setStoredMarks(marks(apply(styles[0])));
  }
  doc.nodesBetween(from, to, (node, pos) => {
    const start = Math.max(from, pos), end = Math.min(to, pos + node.nodeSize);
    const [mark] = marks(apply(styleOf(node.marks)));
    if (mark) tr.addMark(start, end, mark);
    else tr.removeMark(start, end, schema.marks.run);
  });
  return tr;
}
