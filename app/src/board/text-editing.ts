import { closeHistory } from "prosemirror-history";
import { Fragment, Slice, type Node } from "prosemirror-model";
import { EditorState, Plugin, Selection, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { safeLink, maxTextLength, type LabelRun, type RunStyle } from "./model.ts";
import { finishLabel, formattedMarks, kindOf, lineNode } from "./label-state.ts";
import { labelRuns } from "./runs.ts";
import { fromMarkdown, isList, listNumbers, maxListDepth, splitLines, toMarkdown, type BlockType, type LineKind } from "./text-blocks.ts";

/** The most lines a text box can hold. Each line is one entry in the label, so this also bounds the board. */
export const maxLines = 1000;

export type Block = NonNullable<LineKind>;
export const paragraph: LineKind = undefined;

function touched(state: EditorState) {
  const lines: { node: Node; pos: number }[] = [];
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type.name === "line") lines.push({ node, pos });
    return false;
  });
  return lines;
}

/** The kind shared by every selected line, `null` when they differ. */
export function selectionKind(state: EditorState): LineKind | null {
  const kinds = touched(state).map(({ node }) => kindOf(node.attrs));
  const first = kinds[0];
  return kinds.every(kind => kind?.type === first?.type && kind?.level === first?.level) ? first : null;
}

function setKinds(state: EditorState, change: (kind: LineKind, index: number) => LineKind) {
  const tr = state.tr;
  touched(state).forEach(({ node, pos }, index) => {
    const next = change(kindOf(node.attrs), index);
    tr.setNodeMarkup(pos, undefined, lineNode(next));
  });
  return tr;
}

/** Turn the selected lines into a block, or back to paragraphs when they already are one. */
export function toggleBlock(state: EditorState, type: BlockType, level?: number): Transaction {
  const kind = selectionKind(state);
  const same = kind?.type === type && (type !== "heading" || kind.level === level);
  return setKinds(state, existing => {
    if (same) return paragraph;
    // Keep the depth when moving between list kinds, and keep finished tasks finished.
    const list = isList({ type }) && isList(existing);
    return { type, ...(type !== "quote" && { level: list ? existing.level : type === "heading" ? level : 0 }),
      ...(type === "task" && existing?.checked && { checked: existing.checked }) };
  });
}

/** Indent or outdent list items. Null when no selected line is a list item, so Tab keeps its usual job. */
export function shiftList(state: EditorState, delta: 1 | -1): Transaction | null {
  const lines = touched(state).map(({ node }) => kindOf(node.attrs));
  if (!lines.some(isList)) return null;
  const tr = setKinds(state, kind => isList(kind)
    ? { ...kind, level: Math.max(0, Math.min(maxListDepth, (kind.level ?? 0) + delta)) } : kind);
  return tr.docChanged || tr.steps.length ? tr : null;
}

/** Enter. A list or quote continues. A heading is followed by a paragraph. Enter on an empty line ends the block. */
export function splitLine(state: EditorState, plain = false): Transaction {
  const tr = state.tr.deleteSelection();
  const { $from } = tr.selection;
  const kind = kindOf($from.parent.attrs);
  const empty = $from.parent.content.size === 0;
  if (kind && empty && !plain) {
    // An empty nested item steps out one level first, like most editors.
    return tr.setNodeMarkup($from.before(), undefined, lineNode(isList(kind) && kind.level ? { ...kind, level: kind.level - 1 } : paragraph));
  }
  const marks = state.storedMarks ?? $from.marks();
  // A new task starts unchecked. Enter before the words of a finished task moves its check down with them.
  const fresh: LineKind = kind?.type === "task" ? { type: kind.type, level: kind.level } : kind;
  const above = !plain && !empty && $from.parentOffset === 0 && kind?.checked;
  const next: LineKind = plain || kind?.type === "heading" ? paragraph : above ? kind : fresh;
  if (above) tr.setNodeMarkup($from.before(), undefined, lineNode(fresh));
  tr.split($from.pos, 1, [{ type: $from.parent.type, attrs: lineNode(next) }]);
  return tr.ensureMarks(marks).scrollIntoView();
}

/** Backspace at the start of a line. A block returns to a paragraph before it merges into the line above. */
export function backspaceLine(state: EditorState): Transaction | null {
  const { selection } = state;
  if (!selection.empty || selection.$from.parentOffset > 0) return null;
  const { $from } = selection;
  const kind = kindOf($from.parent.attrs);
  if (kind) {
    return state.tr.setNodeMarkup($from.before(), undefined, lineNode(isList(kind) && kind.level ? { ...kind, level: kind.level - 1 } : paragraph));
  }
  return $from.index(0) > 0 ? state.tr.join($from.before()).scrollIntoView() : null;
}

export function deleteForward(state: EditorState): Transaction | null {
  const { selection } = state;
  const { $from } = selection;
  if (!selection.empty || $from.parentOffset < $from.parent.content.size || $from.index(0) >= state.doc.childCount - 1) return null;
  return state.tr.join($from.after()).scrollIntoView();
}

// Typing shortcuts. A prefix like "# " or "- " at the start of a paragraph becomes a block when the space is typed.
const prefixes: [RegExp, (match: RegExpExecArray) => Block][] = [
  [/^(#{1,6})$/, m => ({ type: "heading", level: Math.min(3, m[1].length) })],
  [/^[-*+]$/, () => ({ type: "bullet", level: 0 })],
  [/^\d{1,9}[.)]$/, () => ({ type: "number", level: 0 })],
  [/^>$/, () => ({ type: "quote" })],
];

const taskPrefix = (level?: number): typeof prefixes =>
  [[/^(?:[-*+] )?\[([ xX])\]$/, m => ({ type: "task", level, ...(m[1] !== " " && { checked: true }) })]];

function blockShortcut(view: EditorView, from: number, to: number, text: string) {
  if (text !== " ") return false;
  const { state } = view;
  const $from = state.doc.resolve(from);
  if ($from.parent.type.name !== "line") return false;
  const kind = kindOf($from.parent.attrs);
  const before = $from.parent.textBetween(0, $from.parentOffset);
  // "- " has already made a bullet by the time "[ ]" is typed, so a task starts from one. Enter has already made
  // the next task, so typing the syntax again there sets its check.
  if (kind && kind.type !== "bullet" && kind.type !== "task") return false;
  for (const [pattern, make] of kind ? taskPrefix(kind.level) : prefixes) {
    const match = pattern.exec(before);
    if (!match || from !== to && !state.selection.empty) continue;
    const tr = state.tr.delete($from.start(), from).setNodeMarkup($from.before(), undefined, lineNode(make(match)));
    view.dispatch(tr);
    return true;
  }
  return false;
}

// Inline shortcuts. Typing the closing delimiter of **bold**, *italic*, ~~strike~~, `code` or [text](https://url)
// formats what is between. Undo returns the literal characters.
const inlinePatterns: { typed: string; pattern: RegExp; format: (match: RegExpExecArray) => { text: string; style: RunStyle } }[] = [
  { typed: "*", pattern: /(?:^|[^*\\])(\*\*([^*\s](?:[^*]*[^*\s])?)\*)$/, format: m => ({ text: m[2], style: { marks: ["Bold"] } }) },
  { typed: "~", pattern: /(?:^|[^~\\])(~~([^~\s](?:[^~]*[^~\s])?)~)$/, format: m => ({ text: m[2], style: { marks: ["Strikethrough"] } }) },
  { typed: "*", pattern: /(?:^|[^*\\])(\*([^*\s](?:[^*]*[^*\s])?))$/, format: m => ({ text: m[2], style: { marks: ["Italic"] } }) },
  { typed: "_", pattern: /(?:^|[^\p{L}\p{N}_\\])(_([^_\s](?:[^_]*[^_\s])?))$/u, format: m => ({ text: m[2], style: { marks: ["Italic"] } }) },
  { typed: "`", pattern: /(?:^|[^`\\])(`([^`]+))$/, format: m => ({ text: m[2], style: { code: true } }) },
  { typed: ")", pattern: /(?:^|[^\\])(\[([^\]\n]+)\]\(([^()\s]+))$/, format: m => ({ text: m[2], style: { href: m[3] } }) },
];

function inlineShortcut(view: EditorView, from: number, to: number, typed: string) {
  const { state } = view;
  const $from = state.doc.resolve(from);
  if ($from.parent.type.name !== "line" || from !== to) return false;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  for (const { typed: key, pattern, format } of inlinePatterns) {
    if (key !== typed) continue;
    const match = pattern.exec(before);
    if (!match) continue;
    const { text, style } = format(match);
    if (style.href && !safeLink(style.href)) continue;
    const start = from - match[1].length;
    // One step: the delimiters become their text with the new style, and typing continues unstyled.
    const base = state.storedMarks ?? $from.marks();
    const format2 = style.code ? "Code" : style.href ? { href: style.href } : style.marks![0];
    view.dispatch(state.tr.replaceWith(start, from, state.schema.text(text, formattedMarks(state, base, format2)))
      .setStoredMarks(base));
    return true;
  }
  return false;
}

export function inputRules(onRefuse?: () => void) {
  const size = (doc: Node) => doc.textContent.length + Math.max(0, doc.childCount - 1);
  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        return blockShortcut(view, from, to, text) || inlineShortcut(view, from, to, text);
      },
    },
    // An edit that would pass the text limit or the line limit is refused whole, never cut short.
    filterTransaction(tr, state) {
      if (!tr.docChanged) return true;
      const grows = size(tr.doc) > size(state.doc) || tr.doc.childCount > state.doc.childCount;
      if (grows && (size(tr.doc) > maxTextLength || tr.doc.childCount > maxLines)) {
        onRefuse?.();
        return false;
      }
      return true;
    },
  });
}

/** Number labels for numbered list items, which a line cannot know by itself. */
export function numbering() {
  return new Plugin({
    props: {
      decorations(state) {
        const kinds: LineKind[] = [], positions: { pos: number; size: number }[] = [];
        state.doc.forEach((line, pos) => { kinds.push(kindOf(line.attrs)); positions.push({ pos, size: line.nodeSize }); });
        const numbers = listNumbers(kinds);
        return DecorationSet.create(state.doc, numbers.flatMap((number, index) => number === undefined ? [] :
          [Decoration.node(positions[index].pos, positions[index].pos + positions[index].size, { "data-n": String(number) })]));
      },
    },
  });
}

/** Check or clear the task on the line starting at `pos`. */
export function checkTask(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  const kind = node && kindOf(node.attrs);
  if (kind?.type !== "task") return null;
  // A check is its own undo step, never merged into the typing before it.
  return closeHistory(state.tr).setNodeMarkup(pos, undefined, lineNode({ ...kind, checked: kind.checked ? undefined : true }));
}

/** Toggle every selected task together: all finished clears them, otherwise all become finished. */
export function checkSelected(state: EditorState): Transaction | null {
  const tasks = touched(state).filter(({ node }) => kindOf(node.attrs)?.type === "task");
  if (!tasks.length) return null;
  const checked = tasks.every(({ node }) => kindOf(node.attrs)!.checked) ? undefined : true;
  const tr = closeHistory(state.tr);
  for (const { node, pos } of tasks) tr.setNodeMarkup(pos, undefined, lineNode({ ...kindOf(node.attrs)!, checked }));
  return tr;
}

/** A checkbox at the start of each task line in the editor. */
export function taskBoxes() {
  return new Plugin({
    props: {
      decorations(state) {
        const boxes: Decoration[] = [];
        state.doc.forEach((line, pos) => {
          const kind = kindOf(line.attrs);
          if (kind?.type !== "task") return;
          const checked = !!kind.checked, name = line.textContent;
          boxes.push(Decoration.widget(pos + 1, (view, at) => {
            const box = document.createElement("button");
            box.type = "button";
            box.className = "task-box";
            box.contentEditable = "false";
            box.tabIndex = -1;
            box.setAttribute("role", "checkbox");
            box.setAttribute("aria-checked", String(checked));
            box.setAttribute("aria-label", name || "Task");
            // The caret stays where it was.
            box.addEventListener("mousedown", event => event.preventDefault());
            box.addEventListener("click", () => {
              const tr = checkTask(view.state, at()! - 1);
              if (tr) view.dispatch(tr);
            });
            return box;
          }, { side: -1, ignoreSelection: true, stopEvent: () => true, key: `task-${checked}-${name}` }));
        });
        return DecorationSet.create(state.doc, boxes);
      },
    },
  });
}

/** Markdown for a selection, or plain text when it carries no structure or styling. */
export function selectionText(state: EditorState) {
  const slice = state.selection.content();
  const doc = state.doc.type.create(null, Fragment.from(slice.content.childCount ? slice.content : []));
  if (!doc.childCount) return "";
  const label = finishLabel(EditorState.create({ doc }));
  const plain = !label.blocks && !label.runs?.some(run => run.marks?.length || run.code || run.href);
  return plain ? label.label : toMarkdown(label);
}

/** Pasted text. Markdown becomes structure unless `literal`. The result replaces the selection. */
export function pasteText(state: EditorState, text: string, literal: boolean): Transaction {
  const schema = state.schema;
  const source = text.replace(/\r\n?/g, "\n");
  const parsed = literal ? undefined : fromMarkdown(source);
  const marks = state.storedMarks ?? state.selection.$from.marks();
  const lines: LabelRun[][] = parsed ? splitLines(labelRuns(parsed)) : source.split("\n").map(part => part ? [{ text: part }] : []);
  const kinds = parsed ? parsed.blocks ? Array.from(lines, (_, index) => parsed.blocks!.find(block => block.line === index)) : [] : [];
  const nodes = lines.map((runs, index) => {
    const kind = kinds[index];
    return schema.nodes.line.create(lineNode(kind),
      runs.map(({ text: part, ...style }) => schema.text(part, parsed
        ? style.marks?.length || style.code || style.href ? [schema.mark("run", { style })] : []
        : marks)));
  });
  const tr = state.tr.deleteSelection();
  const { $from } = tr.selection;
  // An empty line takes the pasted lines as they are, structure included.
  if ($from.parent.content.size === 0 && $from.parent.type.name === "line") {
    tr.replaceWith($from.before(), $from.after(), nodes);
    return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.doc.content.size, $from.before() + nodes.reduce((sum, node) => sum + node.nodeSize, 0))), -1)).scrollIntoView();
  }
  return tr.replaceSelection(new Slice(Fragment.from(nodes), 1, 1)).scrollIntoView();
}

