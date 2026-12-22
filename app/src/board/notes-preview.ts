import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Prec, StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";
import { linkTarget, taskChange, webLink } from "./notes-markdown";

// Rich rendering is only paint over the source. Marks reappear where the caret is, and no
// author HTML, image or script ever reaches the DOM.

const setFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => tr.effects.reduce((last, effect) => effect.is(setFocus) ? effect.value : last, value),
  provide: () => EditorView.focusChangeEffect.of((_, focusing) => setFocus.of(focusing)),
});

function touched(state: EditorState, from: number, to: number) {
  return !state.readOnly && state.field(focused) && state.selection.ranges.some(range => range.from <= to && range.to >= from);
}

const openHint = /Mac/.test(globalThis.navigator?.platform ?? "") ? "⌘-click" : "Ctrl-click";
function linkTitle(state: EditorState, target: string) {
  if (webLink(target)) return state.readOnly ? target : `${openHint} to open ${target}`;
  return /^[a-z][a-z\d+.-]*:|^\/\//i.test(target) ? "Only web links open from notes" : `${target} · relative to the exported file`;
}

class Marker extends WidgetType {
  readonly kind: string;
  readonly text: string;
  constructor(kind: string, text = "") { super(); this.kind = kind; this.text = text; }
  eq(other: Marker) { return other.kind === this.kind && other.text === this.text; }
  toDOM() {
    const span = document.createElement("span");
    span.className = this.kind;
    span.textContent = this.text;
    return span;
  }
}

class Task extends WidgetType {
  readonly done: boolean;
  readonly depth: number;
  readonly label: string;
  constructor(done: boolean, depth: number, label: string) { super(); this.done = done; this.depth = depth; this.label = label; }
  eq(other: Task) { return other.done === this.done && other.depth === this.depth && other.label === this.label; }
  toDOM(view: EditorView) {
    const marker = document.createElement("span");
    marker.className = `note-marker note-depth-${this.depth}`;
    const box = marker.appendChild(document.createElement("input"));
    box.type = "checkbox";
    box.checked = this.done;
    box.disabled = view.state.readOnly;
    box.tabIndex = -1;
    box.setAttribute("aria-label", this.label || "Task");
    box.addEventListener("mousedown", event => event.preventDefault());
    box.addEventListener("click", event => {
      event.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(marker));
      const open = /\[[ xX]\]/.exec(line.text);
      const changes = open && taskChange(view.state, line.from + open.index + 1);
      if (changes) view.dispatch({ changes, userEvent: "input" });
    });
    return marker;
  }
  ignoreEvent() { return true; }
}

const inlineTags: Record<string, string> = { StrongEmphasis: "strong", Emphasis: "em", Strikethrough: "del", InlineCode: "code" };

// Build text nodes and a fixed set of elements. Never parse HTML.
function renderInline(state: EditorState, node: SyntaxNode, parent: HTMLElement) {
  let at = node.from;
  const code = node.name === "InlineCode";
  const text = (to: number) => {
    const raw = state.sliceDoc(at, to);
    if (to > at) parent.append(code ? raw.replace(/\\\|/g, "|") : raw);
  };
  for (let child = node.firstChild; child; child = child.nextSibling) {
    text(child.from);
    at = child.to;
    if (/Mark$/.test(child.name) || (child.name === "URL" && node.name === "Link") || child.name === "LinkTitle" || child.name === "LinkLabel") continue;
    if (child.name === "Escape") parent.append(state.sliceDoc(child.from + 1, child.to));
    else if (child.name === "HTMLTag" && /^<br\s*\/?>$/i.test(state.sliceDoc(child.from, child.to))) parent.append(document.createElement("br"));
    else if (inlineTags[child.name]) renderInline(state, child, parent.appendChild(document.createElement(inlineTags[child.name])));
    else if (child.name === "Link" || child.name === "Autolink" || child.name === "URL") {
      const target = linkTarget(state, child);
      const span = parent.appendChild(document.createElement("span"));
      if (target) {
        span.className = "note-link";
        span.dataset.target = target;
        span.title = linkTitle(state, target);
      }
      // Without a definition the brackets are ordinary text.
      if (!target || child.name === "URL") span.append(state.sliceDoc(child.from, child.to));
      else renderInline(state, child, span);
    } else parent.append(state.sliceDoc(child.from, child.to));
  }
  // A link's trailing space before its title is syntax, not text.
  if (node.name !== "Link") text(node.to);
}

function tableCells(state: EditorState, row: SyntaxNode) {
  const cells: (SyntaxNode | undefined)[] = [];
  let column = 0;
  for (let child = row.firstChild; child; child = child.nextSibling) {
    if (child.name === "TableCell") cells[column] = child;
    else if (child.name === "TableDelimiter" && state.sliceDoc(row.from, child.from).trim()) column++;
  }
  return cells;
}

class Table extends WidgetType {
  readonly source: string;
  readonly from: number;
  constructor(source: string, from: number) { super(); this.source = source; this.from = from; }
  // Cells carry offsets relative to the table, so edits above it don't rebuild the widget.
  eq(other: Table) { return other.source === this.source; }
  get estimatedHeight() { return this.source.split("\n").length * 33; }
  toDOM(view: EditorView) {
    const { state } = view;
    const wrap = document.createElement("div");
    wrap.className = "note-table";
    let node: SyntaxNode | null = (ensureSyntaxTree(state, this.from + this.source.length, 50) ?? syntaxTree(state)).resolveInner(this.from, 1);
    while (node && node.name !== "Table") node = node.parent;
    if (!node) { wrap.textContent = this.source; return wrap; }
    const table = wrap.appendChild(document.createElement("table"));
    const rule = node.getChildren("TableDelimiter").map(item => state.sliceDoc(item.from, item.to)).find(text => text.includes("-")) ?? "";
    const align = rule.trim().replace(/^\||\|$/g, "").split("|").map(text => {
      const [left, right] = [/^\s*:/.test(text), /:\s*$/.test(text)];
      return left && right ? "center" : right ? "right" : "left";
    });
    for (const row of [...node.getChildren("TableHeader"), ...node.getChildren("TableRow")]) {
      const header = row.name === "TableHeader";
      const line = table.appendChild(document.createElement(header ? "thead" : "tbody")).appendChild(document.createElement("tr"));
      const cells = tableCells(state, row);
      align.forEach((side, column) => {
        const cell = line.appendChild(document.createElement(header ? "th" : "td"));
        const source = cells[column];
        cell.className = "note-" + side;
        cell.dataset.offset = String((source?.from ?? row.to) - this.from);
        if (source) renderInline(state, source, cell);
      });
    }
    wrap.addEventListener("mousedown", event => {
      if (event.button || view.state.readOnly || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const cell = (event.target as Element).closest<HTMLElement>("[data-offset]");
      view.dispatch({ selection: { anchor: view.posAtDOM(wrap) + Number(cell?.dataset.offset ?? 0) } });
      view.focus();
    });
    return wrap;
  }
  // Links reach the editor's own handler, which decides whether to open them.
  ignoreEvent(event: Event) { return !(event.target as Element).closest?.(".note-link"); }
}

function buildTables(state: EditorState, tree: Tree): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  // Nested tables keep their source. A block widget would hide the enclosing quote or list.
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== "Table" || touched(state, node.from, node.to)) continue;
    ranges.push(Decoration.replace({ widget: new Table(state.sliceDoc(node.from, node.to), node.from), block: true })
      .range(state.doc.lineAt(node.from).from, node.to));
  }
  return Decoration.set(ranges);
}

const tables = StateField.define<{ tree: Tree; set: DecorationSet }>({
  create(state) {
    const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
    return { tree, set: buildTables(state, tree) };
  },
  update(value, tr) {
    const tree = (tr.docChanged && ensureSyntaxTree(tr.state, tr.state.doc.length, 25)) || syntaxTree(tr.state);
    if (!tr.docChanged && !tr.selection && tree === value.tree && !tr.effects.some(effect => effect.is(setFocus))) return value;
    return { tree, set: buildTables(tr.state, tree) };
  },
  provide: field => EditorView.decorations.from(field, value => value.set),
});

// A rendered table is one block to the caret. Step into its first or last row instead of over it.
function stepIntoTable(view: EditorView, forward: boolean) {
  const { main } = view.state.selection;
  if (!main.empty || view.state.readOnly) return false;
  const next = view.moveVertically(main, forward).head;
  let at: number | undefined;
  view.state.field(tables).set.between(Math.min(main.head, next), Math.max(main.head, next), (from, to) => {
    at = forward ? from : view.state.doc.lineAt(to).from;
    return false;
  });
  if (at === undefined) return false;
  view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
  return true;
}

const hide = Decoration.replace({});
const lineClass = (name: string) => Decoration.line({ class: name });

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  const conceal = (from: number, to: number, decoration = hide) => { if (to > from) ranges.push(decoration.range(from, to)); };
  const style = (from: number, to: number, name: string, title?: string) => {
    if (to > from) ranges.push(Decoration.mark({ class: name, attributes: title ? { title } : undefined }).range(from, to));
  };

  for (const { from: start, to: end } of view.visibleRanges) {
    // Deeper items overwrite their parents, so each line indents once.
    const items = new Map<number, { depth: number; indent: number; first: boolean }>();
    const eachLine = (node: { from: number; to: number }, run: (from: number, number: number) => void) => {
      const last = doc.lineAt(Math.min(node.to, end)).number;
      for (let number = doc.lineAt(Math.max(node.from, start)).number; number <= last; number++) run(doc.line(number).from, number);
    };
    syntaxTree(state).iterate({ from: start, to: end, enter(ref) {
      const { name, from, to, node } = ref;
      const active = touched(state, from, to);
      const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
      if (heading) {
        const editing = touched(state, doc.lineAt(from).from, doc.lineAt(to).to);
        eachLine(node, at => ranges.push(lineClass(`note-h note-h${heading[2]}`).range(at)));
        for (const mark of node.getChildren("HeaderMark")) {
          if (editing) style(mark.from, mark.to, "note-syntax");
          else if (heading[1] === "Setext") {
            ranges.push(lineClass("note-collapsed").range(doc.lineAt(mark.from).from));
            conceal(mark.from, mark.to);
          } else if (mark.from === from) conceal(mark.from, mark.to + (/^[ \t]*/.exec(state.sliceDoc(mark.to, to))![0].length));
          else conceal(mark.from - (/[ \t]*$/.exec(state.sliceDoc(from, mark.from))![0].length), mark.to);
        }
      } else if (inlineTags[name]) {
        style(from, to, `note-${inlineTags[name]}`);
        for (const mark of [node.firstChild!, node.lastChild!]) {
          if (active) style(mark.from, mark.to, "note-syntax");
          else conceal(mark.from, mark.to);
        }
      } else if (name === "Link" || name === "Autolink" || (name === "URL" && !/^(Link|Image|Autolink|LinkReference)$/.test(node.parent?.name ?? ""))) {
        const target = linkTarget(state, node);
        if (!target) return;
        const [open, close] = node.getChildren("LinkMark");
        style(open && name === "Link" ? open.to : from, close && name === "Link" ? close.from : to,
          webLink(target) ? "note-link" : "note-link note-link-local", linkTitle(state, target));
        // Leave an empty label visible. Otherwise the link would vanish.
        if (!open || !close || active || (name === "Link" && !state.sliceDoc(open.to, close.from).trim())) return;
        conceal(open.from, open.to);
        conceal(close.from, to);
      } else if (name === "Image") {
        if (active) return false;
        const [open, close] = node.getChildren("LinkMark");
        const url = node.getChild("URL");
        conceal(from, to, Decoration.replace({ widget: new Marker("note-image",
          (close && state.sliceDoc(open.to, close.from)) || (url && state.sliceDoc(url.from, url.to)) || "Image") }));
        return false;
      } else if (name === "Escape") {
        if (!active) conceal(from, from + 1);
      } else if (name === "Blockquote") {
        eachLine(node, at => ranges.push(lineClass("note-quote").range(at)));
      } else if (name === "QuoteMark") {
        const line = doc.lineAt(from);
        if (touched(state, line.from, line.to)) style(from, to, "note-syntax");
        else conceal(from, to + (state.sliceDoc(to, to + 1) === " " ? 1 : 0));
      } else if (name === "FencedCode" || name === "CodeBlock") {
        const first = doc.lineAt(from), last = doc.lineAt(to);
        const fences = node.getChildren("CodeMark");
        eachLine(node, (at, number) => ranges.push(lineClass("note-code"
          + (number === first.number ? " note-code-first" : "") + (number === last.number ? " note-code-last" : "")).range(at)));
        for (const fence of fences) {
          if (active) style(fence.from, fence.to, "note-syntax");
          else {
            ranges.push(lineClass("note-fence").range(doc.lineAt(fence.from).from));
            conceal(fence.from, fence.to);
          }
        }
        const info = node.getChild("CodeInfo");
        if (info) style(info.from, info.to, "note-code-info");
        return false;
      } else if (name === "HorizontalRule") {
        if (active) style(from, to, "note-syntax");
        else conceal(from, to, Decoration.replace({ widget: new Marker("note-rule") }));
      } else if (/^(HTMLBlock|HTMLTag|Comment|CommentBlock|ProcessingInstruction|ProcessingInstructionBlock)$/.test(name)) {
        style(from, to, "note-html");
      } else if (name === "LinkReference") {
        style(from, to, "note-reference");
        return false;
      } else if (name === "Table") {
        eachLine(node, at => ranges.push(lineClass("note-table-source").range(at)));
      } else if (name === "ListItem") {
        let depth = 0;
        for (let parent: SyntaxNode | null = node; parent; parent = parent.parent) if (parent.name === "ListItem") depth++;
        const shown = Math.min(depth, 6);
        const mark = node.getChild("ListMark")!;
        const line = doc.lineAt(from);
        const gap = /^[ \t]*/.exec(state.sliceDoc(mark.to, line.to))![0].length;
        // Leading space belongs to the item unless a quote mark sits before it.
        const lead = from - /[ \t]*$/.exec(state.sliceDoc(line.from, from))![0].length;
        const task = node.getChild("Task")?.getChild("TaskMarker");
        const ordered = node.parent?.name === "OrderedList";
        const content = task ? Math.min(line.to, task.to + 1) : mark.to + gap;
        eachLine(node, (_, number) => items.set(number, { depth: shown, indent: mark.to + gap - line.from, first: number === line.number }));
        const slot = `note-marker note-depth-${shown}`;
        if (content > start && from < end) {
          if (touched(state, lead, content - 1)) style(lead, content, slot + " note-syntax");
          else if (task) {
            const done = /x/i.test(state.sliceDoc(task.from, task.to));
            conceal(lead, content, Decoration.replace({ widget: new Task(done, shown, state.sliceDoc(content, line.to)) }));
            if (done) style(content, line.to, "note-done");
          } else if (ordered) style(lead, content, slot);
          else conceal(lead, content, Decoration.replace({ widget: new Marker(slot, ["•", "◦", "▪"][(depth - 1) % 3]) }));
        }
      }
    } });
    for (const [number, item] of items) {
      const line = doc.line(number);
      ranges.push(lineClass(`note-item note-item-${item.depth}${item.first ? " note-item-first" : ""}`).range(line.from));
      if (item.first) continue;
      const lead = /^[ \t]*/.exec(line.text)![0].length;
      if (lead && !touched(state, line.from, line.from + lead - 1)) conceal(line.from, line.from + Math.min(lead, item.indent));
    }
  }
  return Decoration.set(ranges, true);
}

// Hold the layout still during a pointer selection, then reveal the marks it landed on.
const settle = StateEffect.define<null>();
const formatting = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  pressed = false;
  readonly view: EditorView;
  readonly release = () => {
    if (!this.pressed) return;
    this.pressed = false;
    this.view.dispatch({ effects: settle.of(null) });
  };
  constructor(view: EditorView) {
    this.view = view;
    this.decorations = build(view);
    window.addEventListener("pointerup", this.release);
    window.addEventListener("pointercancel", this.release);
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
      this.decorations = build(update.view);
    } else if (!this.pressed && (update.selectionSet || update.transactions.some(tr => tr.effects.length))) {
      this.decorations = build(update.view);
    }
  }
  destroy() {
    window.removeEventListener("pointerup", this.release);
    window.removeEventListener("pointercancel", this.release);
  }
}, {
  decorations: plugin => plugin.decorations,
  eventHandlers: { pointerdown() { this.pressed = true; } },
});

export const richPreview: Extension = [focused, tables, formatting, Prec.high(keymap.of([
  { key: "ArrowDown", run: view => stepIntoTable(view, true) },
  { key: "ArrowUp", run: view => stepIntoTable(view, false) },
]))];
