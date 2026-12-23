import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyField, historyKeymap } from "@codemirror/commands";
import {
  bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting,
} from "@codemirror/language";
import { closeSearchPanel, highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, type Transaction } from "@codemirror/state";
import {
  drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars,
  keymap, lineNumbers, placeholder,
} from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { adoptBlockedStyles } from "./cm-styles";
import { codeBytes, indentation, languageNames, lineSeparator, type CodeLanguage } from "./code";
import { escape, shiftTab, tab } from "./code-keys";
import { loadLanguage } from "./code-languages";
import type { Point } from "./model";

export interface CodeEditorProps {
  /** Board and node, so undo history and scroll survive the panel leaving the screen. */
  sessionKey: string;
  name: string;
  source: string;
  language: CodeLanguage;
  readOnly: boolean;
  /** Columns per indent level and per tab character, from this device's settings. */
  indent: number;
  active: boolean;
  /** The pointer position that started editing, if a pointer did. */
  entry: RefObject<Point | undefined>;
  /** Changes with the camera, so lines scrolled into the window get drawn. */
  view: string;
  /** Changes when the browser may have moved this panel's element and reset its scroll. */
  layout: string;
  onChange: (source: string) => void;
  onLeave: () => void;
  onSave: () => void;
  /** The most the source may cost in the saved board. */
  allowance: () => number;
  onRefuse: () => void;
}

type Session = { state: { doc: string }; top: number; left: number };
const sessions = new Map<string, Session>();

export default function CodeEditor(props: CodeEditorProps) {
  const { sessionKey, name, source, language, readOnly, active, indent, entry } = props;
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const scroll = useRef({ top: 0, left: 0 });
  const mode = useRef(new Compartment());
  const grammar = useRef(new Compartment());
  const spacing = useRef(new Compartment());
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });

  function behavior() {
    const { active, readOnly, name, language } = latest.current;
    const editable = active && !readOnly;
    return [
      EditorState.readOnly.of(!editable),
      EditorView.editable.of(editable),
      active ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
      EditorView.contentAttributes.of({
        "aria-label": `${languageNames[language]} source, ${name}`,
        "aria-keyshortcuts": "Escape Control+M",
        // A viewer's text still takes focus, for selection, copy and find.
        ...active && readOnly && { tabindex: "0", "aria-readonly": "true" },
      }),
    ];
  }

  function indenting(doc: string) {
    const { indent } = latest.current;
    return [indentUnit.of(indentation(doc, indent)), EditorState.tabSize.of(indent)];
  }

  function createState(doc: string, saved?: Session["state"]) {
    const extensions = [
      EditorState.lineSeparator.of(lineSeparator(doc)),
      spacing.current.of(indenting(doc)),
      EditorState.allowMultipleSelections.of(true),
      lineNumbers(), foldGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(),
      indentOnInput(), bracketMatching(), closeBrackets(), highlightSelectionMatches(), search({ top: true }),
      syntaxHighlighting(classHighlighter),
      placeholder("Type or paste code"),
      EditorState.phrases.of({ next: "Next", previous: "Previous", all: "All", replace: "Replace", "replace all": "Replace all",
        "match case": "Match case", regexp: "Regex", "by word": "Whole word" }),
      // Pasted line endings follow the document instead of mixing two styles.
      EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n?|\n/g, state.lineBreak)),
      mode.current.of(behavior()),
      grammar.current.of([]),
      Prec.high(keymap.of([
        { key: "Escape", run: escape(() => latest.current.onLeave()) },
        { key: "Mod-s", preventDefault: true, run: () => { latest.current.onSave(); return true; } },
        // Never open the browser's file dialog from inside a panel.
        { key: "Mod-o", preventDefault: true, run: () => true },
        { key: "Tab", run: tab, shift: shiftTab },
      ])),
      keymap.of([...closeBracketsKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...defaultKeymap]),
    ];
    return saved
      ? EditorState.fromJSON(saved, { extensions }, { history: historyField })
      : EditorState.create({ doc, extensions });
  }

  // Every edit passes through here, including undo, so nothing over the limit ever lands.
  function dispatch(transactions: readonly Transaction[], view: EditorView) {
    const changed = transactions.some(transaction => transaction.docChanged);
    if (changed) {
      const next = transactions[transactions.length - 1].newDoc;
      if (next.length > view.state.doc.length &&
          codeBytes(next.sliceString(0, undefined, view.state.lineBreak)) > latest.current.allowance()) {
        latest.current.onRefuse();
        return;
      }
    }
    view.update(transactions);
    if (changed) latest.current.onChange(view.state.sliceDoc());
  }

  function highlight() {
    const view = editor.current!, { language } = latest.current;
    loadLanguage(language).then(extension => {
      if (editor.current !== view || latest.current.language !== language) return;
      view.dispatch({ effects: grammar.current.reconfigure(extension) });
      adoptBlockedStyles();
    }).catch(() => {
      // Unhighlighted source is still the whole source. The next use retries.
    });
  }

  useLayoutEffect(() => {
    const session = sessions.get(sessionKey);
    // Undo or another writer may have replaced the text. Never restore a stale copy over it.
    const current = session?.state.doc === latest.current.source ? session : undefined;
    const view = editor.current = new EditorView({
      parent: host.current!, state: createState(latest.current.source, current?.state), dispatchTransactions: (trs, view) => dispatch(trs, view),
    });
    adoptBlockedStyles();
    highlight();
    scroll.current = { top: current?.top ?? 0, left: current?.left ?? 0 };
    view.scrollDOM.scrollTop = scroll.current.top;
    view.scrollDOM.scrollLeft = scroll.current.left;
    const remember = () => { scroll.current = { top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft }; };
    view.scrollDOM.addEventListener("scroll", remember, { passive: true });
    return () => {
      sessions.delete(sessionKey);
      sessions.set(sessionKey, { state: view.state.toJSON({ history: historyField }), ...scroll.current });
      // Recent panels only. Each entry holds its text and undo history.
      if (sessions.size > 12) sessions.delete(sessions.keys().next().value!);
      editor.current = null;
      view.destroy();
    };
  }, [sessionKey]);

  useLayoutEffect(() => {
    const view = editor.current!;
    if (view.state.sliceDoc() === source) return;
    view.setState(createState(source));
    highlight();
  }, [source]);

  useLayoutEffect(() => highlight(), [language]);

  // Text, caret, undo history and scroll all stay as they are.
  useLayoutEffect(() => {
    const view = editor.current!;
    view.dispatch({ effects: spacing.current.reconfigure(indenting(view.state.sliceDoc())) });
    adoptBlockedStyles();
  }, [indent]);

  useLayoutEffect(() => {
    const view = editor.current!;
    view.dispatch({ effects: mode.current.reconfigure(behavior()) });
    adoptBlockedStyles();
  }, [active, readOnly, name, language]);

  useLayoutEffect(() => {
    const view = editor.current!;
    if (!active) {
      closeSearchPanel(view);
      // Tab indents again the next time this panel is edited.
      view.setTabFocusMode(false);
      return;
    }
    view.focus();
    const at = entry.current;
    entry.current = undefined;
    const position = at && view.posAtCoords(at);
    if (position !== undefined && position !== null) view.dispatch({ selection: { anchor: position } });
  }, [active]);

  useEffect(() => { editor.current!.requestMeasure(); }, [props.view]);

  useLayoutEffect(() => {
    const element = editor.current!.scrollDOM;
    element.scrollTop = scroll.current.top;
    element.scrollLeft = scroll.current.left;
  }, [props.layout]);

  return <div ref={host} className="code-doc" />;
}
