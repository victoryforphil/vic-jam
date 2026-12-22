import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  insertLink, lineBreak, linkAt, markdown, nest, newline, setHeading, toggleInline, toggleList, toggleTask, webLink,
} from "./notes-markdown";

export interface NotesEditorProps {
  id: string;
  label: string;
  source: string;
  readOnly: boolean;
  /** Caret, scroll and undo for each section visited in this window. */
  sessions: Map<string, { state: EditorState; top: number }>;
  /** Set before opening to move focus into the document. Switching sections alone never does. */
  takeFocus: RefObject<boolean>;
  onChange: (id: string, source: string) => void;
  onBlur: () => void;
  onExit: () => void;
  onSave: () => void;
  onError: (message: string) => void;
}

// The gateway and desktop CSP block injected <style> elements. The same rules are allowed as
// a constructed sheet, so adopt the ones the browser refused.
function adoptBlockedStyles() {
  for (const tag of document.head.querySelectorAll("style")) {
    if (tag.sheet || !tag.textContent?.includes(".cm-content") || tag.dataset.adopted) continue;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(tag.textContent);
    document.adoptedStyleSheets = [sheet, ...document.adoptedStyleSheets];
    tag.dataset.adopted = "";
  }
}

export default function NotesEditor(props: NotesEditorProps) {
  const { id, label, source, readOnly, sessions, takeFocus } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const shown = useRef("");
  const latest = useRef(props);
  const naming = useRef(new Compartment());
  useLayoutEffect(() => { latest.current = props; });

  const identity = () => EditorView.contentAttributes.of({
    "aria-label": `Markdown for ${label}`, "aria-keyshortcuts": "Escape Control+Shift+M Meta+Shift+M",
    // Read-only documents still need a tab stop for scrolling and links.
    ...readOnly && { tabindex: "0", "aria-readonly": "true" },
  });

  function open(url: string) {
    const target = webLink(url);
    if (!target) return;
    if (isTauri()) {
      void invoke("open_source", { url: target }).catch(() => latest.current.onError("Could not open the link in your browser."));
    } else window.open(target, "_blank", "noopener,noreferrer");
  }

  function createState() {
    const extensions = [
      markdown,
      syntaxHighlighting(classHighlighter),
      EditorState.lineSeparator.of(lineBreak(source)),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      history(),
      drawSelection(),
      placeholder("Why does this section exist? Add decisions, tradeoffs and links."),
      naming.current.of(identity()),
      // Pasted line endings follow the document instead of mixing two styles.
      EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n?|\n/g, state.lineBreak)),
      Prec.high(keymap.of([
        { key: "Escape", run: () => { latest.current.onExit(); return true; } },
        { key: "Mod-s", preventDefault: true, run: () => { latest.current.onSave(); return true; } },
        { key: "Mod-b", preventDefault: true, run: toggleInline("Bold") },
        { key: "Mod-i", preventDefault: true, run: toggleInline("Italic") },
        { key: "Mod-Shift-x", preventDefault: true, run: toggleInline("Strikethrough") },
        { key: "Mod-e", preventDefault: true, run: toggleInline("Code") },
        { key: "Mod-k", preventDefault: true, run: insertLink },
        // Markdown has no underline. Swallow the chord so browsers don't open page source.
        { key: "Mod-u", run: () => true },
        ...[1, 2, 3].map(level => ({ key: `Mod-Alt-${level}`, preventDefault: true, run: setHeading(level) })),
        { key: "Mod-Shift-7", preventDefault: true, run: toggleList("Numbers") },
        { key: "Mod-Shift-8", preventDefault: true, run: toggleList("Bullets") },
        { key: "Mod-Shift-9", preventDefault: true, run: toggleList("Tasks") },
        { key: "Mod-Enter", run: editor => {
          const target = linkAt(editor.state, editor.state.selection.main.head);
          if (target && webLink(target)) open(target);
          else toggleTask(editor);
          return true;
        } },
        { key: "Enter", run: newline },
        { key: "Tab", run: nest(false), shift: nest(true) },
      ])),
      keymap.of([...historyKeymap, ...defaultKeymap]),
      EditorView.domEventHandlers({
        paste(event, editor) {
          const url = event.clipboardData?.getData("text/plain").trim() ?? "";
          const { from, to, empty } = editor.state.selection.main;
          const text = editor.state.sliceDoc(from, to);
          if (readOnly || empty || /[\[\]\n]/.test(text) || webLink(text) || !webLink(url)) return false;
          event.preventDefault();
          editor.dispatch({ changes: { from, to, insert: `[${text}](${url})` }, selection: { anchor: from + text.length + url.length + 4 }, userEvent: "input.paste" });
          return true;
        },
        mousedown(event, editor) {
          if (event.button || !(readOnly || event.metaKey || event.ctrlKey)) return false;
          const pos = editor.posAtCoords({ x: event.clientX, y: event.clientY });
          const target = pos === null ? undefined : linkAt(editor.state, pos);
          if (!target || !webLink(target)) return false;
          event.preventDefault();
          open(target);
          return true;
        },
        blur() { latest.current.onBlur(); },
      }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) latest.current.onChange(shown.current, update.state.sliceDoc());
      }),
    ];
    return EditorState.create({ doc: source, extensions });
  }

  function remember(editor: EditorView) {
    sessions.set(shown.current, { state: editor.state, top: editor.scrollDOM.scrollTop });
    // Keep recent sections only. Each state holds its document and undo history.
    if (sessions.size > 12) sessions.delete(sessions.keys().next().value!);
  }

  useLayoutEffect(() => {
    const editor = view.current = new EditorView({ parent: host.current!, state: EditorState.create() });
    adoptBlockedStyles();
    return () => {
      remember(editor);
      editor.destroy();
      view.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const editor = view.current!;
    if (shown.current === id && editor.state.readOnly === readOnly && editor.state.sliceDoc() === source) return;
    if (shown.current && shown.current !== id) remember(editor);
    shown.current = id;
    const session = sessions.get(id);
    sessions.delete(id);
    // Another board or an agent may have replaced the text. Never restore a stale copy over it.
    const current = session && session.state.sliceDoc() === source && session.state.readOnly === readOnly;
    editor.setState(current ? session.state : createState());
    editor.scrollDOM.scrollTop = current ? session.top : 0;
  }, [id, readOnly, source]);

  useLayoutEffect(() => {
    view.current!.dispatch({ effects: naming.current.reconfigure(identity()) });
  }, [id, readOnly, label]);

  useLayoutEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    view.current!.focus();
  });

  return <div ref={host} className="notes-doc" data-raw />;
}
