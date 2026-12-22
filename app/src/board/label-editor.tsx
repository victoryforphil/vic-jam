import { useLayoutEffect, useRef, useState } from "react";
import { TextSelection } from "prosemirror-state";
import { createPortal } from "react-dom";
import { redo, undo } from "prosemirror-history";
import { EditorView } from "prosemirror-view";
import { FormatToolbar, markShortcut } from "./format-toolbar";
import { finishLabel, formatSelection, selectionStyles, startLabel } from "./label-state";
import type { Label } from "./model";
import type { Format } from "./runs";
import "prosemirror-view/style/prosemirror.css";

type Finish = "blur" | "commit" | "cancel" | "extend";

export function LabelEditor({ value, defaultSize, multiline = false, onFinish }: {
  value: Label;
  defaultSize: number;
  multiline?: boolean;
  onFinish: (patch: Label | undefined, reason: Finish) => void | boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const done = useRef(false);
  const composing = useRef(false);
  const [initial] = useState(() => startLabel(value));
  const [state, setState] = useState(initial);
  const [link, setLink] = useState(false);
  const [surface, setSurface] = useState<Element | null>(null);
  const styles = selectionStyles(state);
  const canLink = !state.selection.empty || !!styles[0].href;
  const handleKey = useRef(keyDown);
  useLayoutEffect(() => { handleKey.current = keyDown; });

  useLayoutEffect(() => {
    const editor = new EditorView(host.current!, {
      state: initial,
      attributes: { role: "textbox", "aria-label": multiline ? "Edit canvas text" : "Edit label", "aria-multiline": "true",
        "aria-keyshortcuts": multiline ? "Alt+F10 Control+Enter Meta+Enter" : "Alt+F10" },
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
          if (text) editor.dispatch(editor.state.tr.insertText(text.replace(/\r\n?/g, "\n")));
          return true;
        },
        drop(_, event) { event.preventDefault(); return true; },
      },
    });
    view.current = editor;
    setSurface(host.current!.closest(".jam"));
    editor.focus();
    return () => { editor.destroy(); view.current = null; };
  }, [initial, multiline]);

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

  function resume() {
    view.current?.focus();
    setLink(false);
  }

  function format(change: Format) {
    const editor = view.current!;
    editor.dispatch(formatSelection(editor.state, change));
    resume();
  }

  function keyDown(event: KeyboardEvent) {
    if (composing.current || event.isComposing || event.keyCode === 229) return;
    const editor = view.current!;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    const mark = markShortcut(event);
    if (mod && (key === "home" || key === "end" || key === "a")) {
      // An immediate jump to offset zero can look like a browser focus reset.
      event.preventDefault();
      const { doc, selection, tr } = editor.state;
      const head = key === "home" ? 0 : doc.content.size;
      const anchor = key === "a" ? 0 : event.shiftKey ? selection.anchor : head;
      editor.dispatch(tr.setSelection(TextSelection.create(doc, anchor, head)).scrollIntoView());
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
    } else if (key === "escape" || key === "enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (key === "escape") finish("cancel");
      else if (multiline ? !mod : event.shiftKey) editor.dispatch(editor.state.tr.insertText("\n"));
      else finish(mod && !multiline ? "extend" : "commit");
    }
  }

  return <div className="label-editor" onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && !toolbar.current?.contains(event.relatedTarget)) finish("blur");
    }}
    onKeyDown={event => event.stopPropagation()}>
    <div ref={host}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} />
    {surface && createPortal(
      <div ref={toolbar} className="inline-tools" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !host.current?.contains(event.relatedTarget)) finish("blur");
      }} onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); resume(); }
      }}>
        <FormatToolbar key={String(link)} styles={styles} defaultSize={defaultSize} onFormat={format}
          link={{ open: link, enabled: canLink, show: () => setLink(true), close: resume }} />
      </div>, surface)}
  </div>;
}
