import { useLayoutEffect, useRef, useState } from "react";
import { TextSelection } from "prosemirror-state";
import { createPortal } from "react-dom";
import { redo, undo } from "prosemirror-history";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { BlockToolbar, blockShortcut, type BlockChange } from "./block-toolbar";
import { FormatToolbar, markShortcut } from "./format-toolbar";
import { useSelectionTools } from "./use-fill-position";
import { docBounds, finishLabel, formatSelection, selectionStyles, startLabel } from "./label-state";
import type { Label } from "./model";
import { runFontSize, type Format } from "./runs";
import {
  backspaceLine, checkSelected, deleteForward, inputRules, numbering, pasteText, selectionKind, selectionText, shiftList, splitLine,
  taskBoxes, toggleBlock,
} from "./text-editing";
import type { TextBlock } from "./text-blocks";
import "prosemirror-view/style/prosemirror.css";

type Finish = "blur" | "commit" | "cancel" | "extend";

type Structured = Label & { blocks?: TextBlock[] };

/** `multiline` is a standalone text box: lines can be headings, list items and quotes, and Markdown shortcuts apply. */
export function LabelEditor({ value, defaultSize, multiline = false, grows = false, dock, onFinish, onSave, onRefuse, onType, boxHeight, onBelow }: {
  value: Structured;
  defaultSize: number;
  multiline?: boolean;
  /** The box grows with the text, so nothing around the text has to scroll. */
  grows?: boolean;
  /** Places the text controls beside the label instead of at the top of the canvas. */
  dock?: (bar: HTMLElement) => () => void;
  onFinish: (patch: Structured | undefined, reason: Finish) => void | boolean;
  /** Save JSON, once the text is on the board. */
  onSave: () => void;
  onRefuse?: () => void;
  /** The text as it stands, to keep it safe and size its box while typing. Undefined when nothing has changed. */
  onType?: (label: Structured | undefined) => void;
  /** The height that box has now. When it changes, a caret pushed off the screen reports how far through `onBelow`. */
  boxHeight?: number;
  onBelow?: (distance: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const done = useRef(false);
  const composing = useRef(false);
  const literal = useRef(false);
  const refuse = useRef(onRefuse);
  const typed = useRef(onType);
  const below = useRef(onBelow);
  useLayoutEffect(() => { refuse.current = onRefuse; typed.current = onType; below.current = onBelow; });
  const [initial] = useState(() => {
    const start = startLabel(value, multiline);
    return multiline ? start.reconfigure({ plugins: [...start.plugins, numbering(), taskBoxes(), inputRules(() => refuse.current?.())] }) : start;
  });
  const [state, setState] = useState(initial);
  const [link, setLink] = useState(false);
  const [surface, setSurface] = useState<Element | null>(null);
  // The portaled toolbars mount and resize without rendering the editor above.
  useSelectionTools(() => host.current?.closest<HTMLElement>(".jam"));
  const styles = selectionStyles(state);
  const canLink = !state.selection.empty || !!styles[0].href;
  const kind = multiline ? selectionKind(state) : undefined;
  const handleKey = useRef(keyDown);
  useLayoutEffect(() => { handleKey.current = keyDown; });

  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: initial,
      attributes: { role: "textbox", "aria-label": multiline ? "Edit canvas text" : "Edit label", "aria-multiline": "true",
        "aria-keyshortcuts": multiline ? "Alt+F10 Control+Enter Meta+Enter Control+Alt+Enter Meta+Alt+Enter Control+Shift+V Meta+Shift+V" : "Alt+F10" },
      dispatchTransaction(transaction) {
        const next = editor.state.apply(transaction);
        editor.updateState(next);
        setState(next);
      },
      handleKeyDown(_, event) {
        handleKey.current(event);
        return event.defaultPrevented;
      },
      handleDOMEvents: {
        paste(editor, event) {
          event.preventDefault();
          const text = event.clipboardData?.getData("text/plain");
          if (!text) return true;
          // Markdown converts to structure. Ctrl/⌘+Shift+V keeps every character literal.
          const keepLiteral = literal.current;
          literal.current = false;
          if (multiline) editor.dispatch(pasteText(editor.state, text, keepLiteral));
          else editor.dispatch(editor.state.tr.insertText(text.replace(/\r\n?/g, "\n")));
          return true;
        },
        copy: multiline ? copyMarkdown : undefined,
        cut: multiline ? (editor, event) => {
          if (!copyMarkdown(editor, event)) return false;
          editor.dispatch(editor.state.tr.deleteSelection());
          return true;
        } : undefined,
        drop(_, event) { event.preventDefault(); return true; },
      },
      // Scrolling would shift the board.
      handleScrollToSelection: () => grows,
    });
    view.current = editor;
    setSurface(host.current!.closest(".jam"));
    editor.focus();
    return () => { editor.destroy(); view.current = null; };
  }, [initial, multiline, grows]);

  useLayoutEffect(() => {
    typed.current?.(state.doc.eq(initial.doc) ? undefined : finishLabel(state));
  }, [state.doc, initial]);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor || boxHeight === undefined) return;
    // The dock, its hint and the tools stacked on it would cover a caret that runs under them.
    const box = editor.dom.getBoundingClientRect();
    const covers = Array.from(editor.dom.closest(".jam")!.querySelectorAll(".tools, .compact-tools, .zoom, .undo, .text-hint, .inline-tools > .surface"),
      item => item.getBoundingClientRect())
      .filter(item => item.width && item.bottom > box.top && item.right > box.left && item.left < box.right);
    const floor = Math.min(innerHeight - 118, ...covers.map(item => item.top - 8));
    const distance = editor.coordsAtPos(editor.state.selection.head).bottom - floor;
    if (distance > 0) below.current?.(distance);
  }, [boxHeight]);

  useLayoutEffect(() => {
    const bar = toolbar.current?.querySelector<HTMLElement>(".formatting");
    if (dock && bar) return dock(bar);
  });

  function copyMarkdown(editor: EditorView, event: Event) {
    const data = (event as ClipboardEvent).clipboardData;
    if (!data || editor.state.selection.empty) return false;
    // The text is Markdown when the selection has structure or styling, so it survives outside the canvas.
    data.setData("text/plain", selectionText(editor.state));
    event.preventDefault();
    return true;
  }

  function finish(reason: Finish) {
    const editor = view.current;
    if (!editor || done.current) return;
    done.current = true;
    const changed = !editor.state.doc.eq(initial.doc);
    if (onFinish(reason !== "cancel" && changed ? finishLabel(editor.state) : undefined, reason) === false) {
      done.current = false;
      editor.focus();
    }
  }

  /** The same shortcut as on the canvas. Finishing first puts the typed text in the file. */
  function saveShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "repeat" | "preventDefault">) {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "s") return false;
    event.preventDefault();
    if (event.repeat || composing.current) return true;
    finish("commit");
    if (done.current) onSave();
    return true;
  }

  function resume() {
    view.current?.focus();
    setLink(false);
  }

  function previewSize(size?: number) {
    view.current?.setProps({
      decorations: size === undefined ? undefined : ({ doc, selection }) => selection.empty ? null
        : DecorationSet.create(doc, [Decoration.inline(selection.from, selection.to, { style: `font-size: ${runFontSize(size)}` })]),
    });
  }

  function format(change: Format) {
    const editor = view.current!;
    editor.dispatch(formatSelection(editor.state, change));
    resume();
  }

  function block(change: BlockChange) {
    const editor = view.current!;
    const tr = change === "indent" || change === "outdent" ? shiftList(editor.state, change === "indent" ? 1 : -1)
      : toggleBlock(editor.state, change.type, change.level);
    if (tr) editor.dispatch(tr);
    resume();
  }

  function keyDown(event: KeyboardEvent) {
    if (saveShortcut(event)) return;
    if (composing.current || event.isComposing || event.keyCode === 229) return;
    const editor = view.current!;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    literal.current = mod && event.shiftKey && key === "v";
    const mark = markShortcut(event);
    if (mod && (key === "home" || key === "end" || key === "a")) {
      // An immediate jump to offset zero can look like a browser focus reset.
      event.preventDefault();
      const { doc, selection, tr } = editor.state;
      const bounds = docBounds(doc);
      const head = key === "home" ? bounds.from : bounds.to;
      const anchor = key === "a" ? bounds.from : event.shiftKey ? selection.anchor : head;
      editor.dispatch(tr.setSelection(TextSelection.create(doc, anchor, head)).scrollIntoView());
    } else if (multiline && blockShortcut(event)) {
      event.preventDefault();
      if (!event.repeat) block(blockShortcut(event)!);
    } else if (multiline && key === "tab" && !mod && !event.altKey) {
      // Tab indents a list item. Elsewhere it leaves the text, as everywhere else on the canvas.
      const tr = shiftList(editor.state, event.shiftKey ? -1 : 1);
      if (tr) { event.preventDefault(); editor.dispatch(tr); }
    } else if (multiline && (key === "backspace" || key === "delete") && !mod && !event.altKey && !event.shiftKey) {
      const tr = key === "backspace" ? backspaceLine(editor.state) : deleteForward(editor.state);
      if (tr) { event.preventDefault(); editor.dispatch(tr); }
    } else if (mark) {
      event.preventDefault();
      if (!event.repeat) format(mark);
    } else if (mod && key === "k") {
      event.preventDefault();
      if (!editor.state.selection.empty || selectionStyles(editor.state)[0].href) setLink(true);
    } else if (mod && (key === "z" || key === "y")) {
      event.preventDefault();
      (key === "y" || event.shiftKey ? redo : undo)(editor.state, editor.dispatch);
    } else if (event.altKey && key === "f10") {
      event.preventDefault();
      toolbar.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
    } else if (multiline && mod && event.altKey && key === "enter") {
      event.preventDefault();
      const tr = !event.repeat && checkSelected(editor.state);
      if (tr) editor.dispatch(tr);
    } else if (key === "escape" || key === "enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (key === "escape") finish("cancel");
      else if (multiline ? !mod : event.shiftKey) editor.dispatch(multiline ? splitLine(editor.state, event.shiftKey) : editor.state.tr.insertText("\n"));
      else finish(mod && !multiline ? "extend" : "commit");
    }
  }

  // The caption drops its typeface and size during an edit. The editor takes them, so lines keep their place.
  const look = finishLabel(state);
  return <div className="label-editor" data-leading={look.runs ? "runs" : look.typeface || look.fontSize ? "font" : undefined}
    data-typeface={look.typeface} style={{ fontSize: look.fontSize }} onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && !toolbar.current?.contains(event.relatedTarget)) finish("blur");
    }}
    onKeyDown={event => event.stopPropagation()}>
    <div ref={host}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
    {surface && createPortal(
      <div ref={toolbar} className="inline-tools" data-docked={dock ? "" : undefined} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !host.current?.contains(event.relatedTarget)) finish("blur");
      }} onKeyDown={event => {
        if (saveShortcut(event)) return;
        if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); resume(); }
      }}>
        <FormatToolbar key={String(link)} styles={styles} defaultSize={defaultSize} previewSize={previewSize} onFormat={format}
          link={{ open: link, enabled: canLink, show: () => setLink(true), close: resume }} />
        {multiline && !link && <BlockToolbar kind={kind} onBlock={block} />}
      </div>, surface)}
  </div>;
}
