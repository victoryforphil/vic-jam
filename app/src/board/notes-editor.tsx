import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Compartment, EditorState, Prec, type StateCommand } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder } from "@codemirror/view";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  Bold, Code, Heading, Italic, Link, List, ListOrdered, ListTodo, SquareCode, Strikethrough, Table, TextQuote,
  type LucideIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarSeparator } from "../components/instrument/toolbar";
import {
  activeFormats, insertCodeBlock, insertLink, insertTable, lineBreak, linkAt, markdown, nest, newline, setHeading,
  toggleInline, toggleList, toggleQuote, toggleTask, webLink, type Format,
} from "./notes-markdown";
import { richPreview } from "./notes-preview";

const mac = /Mac/.test(navigator.platform);
const tools: readonly (readonly [Format, LucideIcon, StateCommand, string?])[][] = [
  [["Heading", Heading, setHeading(0), "Alt 1–3"], ["Bold", Bold, toggleInline("Bold"), "B"], ["Italic", Italic, toggleInline("Italic"), "I"],
    ["Strikethrough", Strikethrough, toggleInline("Strikethrough"), "Shift X"], ["Code", Code, toggleInline("Code"), "E"],
    ["Link", Link, insertLink, "K"]],
  [["Bullets", List, toggleList("Bullets"), "Shift 8"], ["Numbers", ListOrdered, toggleList("Numbers"), "Shift 7"],
    ["Tasks", ListTodo, toggleList("Tasks"), "Shift 9"]],
  [["Quote", TextQuote, toggleQuote], ["Code block", SquareCode, insertCodeBlock], ["Table", Table, insertTable]],
];

export interface NotesEditorProps {
  id: string;
  label: string;
  source: string;
  raw: boolean;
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
  const { id, label, source, raw, readOnly, sessions, takeFocus } = props;
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const shown = useRef("");
  const latest = useRef(props);
  const preview = useRef(new Compartment());
  const naming = useRef(new Compartment());
  const [formats, setFormats] = useState<Set<Format>>(() => new Set());
  useLayoutEffect(() => { latest.current = props; });

  const identity = () => EditorView.contentAttributes.of({
    "aria-label": `Notes for ${label}`, "aria-keyshortcuts": "Escape Alt+F10",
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
      EditorState.lineSeparator.of(lineBreak(source)),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      history(),
      drawSelection(),
      placeholder("Why does this section exist? Add decisions, tradeoffs and links."),
      preview.current.of(raw ? [] : richPreview),
      naming.current.of(identity()),
      // Pasted line endings follow the document instead of mixing two styles.
      EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n?|\n/g, state.lineBreak)),
      Prec.high(keymap.of([
        { key: "Escape", run: () => { latest.current.onExit(); return true; } },
        { key: "Alt-F10", run: () => { toolbar.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus(); return true; } },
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
          if (event.button || !(readOnly || (mac ? event.metaKey : event.ctrlKey))) return false;
          const element = (event.target as Element).closest<HTMLElement>(".note-link");
          if (!element) return false;
          const target = element.dataset.link ?? linkAt(editor.state, editor.posAtDOM(element, 0) + 1);
          if (!target || !webLink(target)) return false;
          event.preventDefault();
          open(target);
          return true;
        },
        blur() { latest.current.onBlur(); },
      }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) latest.current.onChange(shown.current, update.state.sliceDoc());
        if (update.docChanged || update.selectionSet) setFormats(activeFormats(update.state));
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
    if (shown.current && shown.current !== id) remember(editor);
    shown.current = id;
    const session = sessions.get(id);
    sessions.delete(id);
    // Another board or an agent may have replaced the text. Never restore a stale copy over it.
    const current = session && session.state.sliceDoc() === source && session.state.readOnly === readOnly;
    editor.setState(current ? session.state : createState());
    editor.scrollDOM.scrollTop = current ? session.top : 0;
    setFormats(activeFormats(editor.state));
  }, [id]);

  useLayoutEffect(() => {
    view.current!.dispatch({ effects: [preview.current.reconfigure(raw ? [] : richPreview), naming.current.reconfigure(identity())] });
  }, [id, raw, label]);

  useLayoutEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    view.current!.focus();
  });

  return <>
    {!readOnly && <div ref={toolbar} onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      view.current?.focus();
    }}>
      <Toolbar label="Notes formatting" className="notes-tools" onPointerDown={event => event.preventDefault()}>
        {tools.map((group, index) => [
          index > 0 && <ToolbarSeparator key={index} />,
          ...group.map(([name, Icon, command, keys]) => (
            <Button key={name} variant="ghost" iconOnly icon={<Icon />} aria-label={name} pressed={formats.has(name)}
              title={keys ? `${name} (${mac ? "⌘" : "Ctrl"} ${keys})` : name}
              onClick={() => { command(view.current!); view.current!.focus(); }} />
          )),
        ])}
      </Toolbar>
    </div>}
    <div ref={host} className="notes-doc" data-raw={raw || undefined} />
  </>;
}
