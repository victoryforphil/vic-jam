import "@blocknote/mantine/style.css";
import { BlockNoteSchema, defaultBlockSpecs, defaultStyleSpecs, formatKeyboardShortcut, type BlockNoteEditor } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { BlockNoteView } from "@blocknote/mantine";
import {
  BlockNoteViewEditor, BlockTypeSelect, CreateLinkButton, PortalElementOverride, SuggestionMenuController,
  blockTypeSelectItems, getDefaultReactSlashMenuItems, useComponentsContext, useCreateBlockNote, useEditorState,
} from "@blocknote/react";
import { Bold, Code, Ellipsis, Italic, Link, List, ListOrdered, ListTodo, Quote, SquareCode, Strikethrough, Table } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../components/instrument/button";
import { Toolbar } from "../components/instrument/toolbar";
import { blockMarkdown, notesWebLink } from "./notes-blocks-markdown";
import type { NotesEditorProps } from "./notes-editor";
import { selectedNotesTable } from "./notes-table-selection";
import { NotesTableToolbar } from "./notes-table-toolbar";
import { NotesTables, NotesTableTrash } from "./notes-tables";
import "./notes-blocks.css";

const appearanceRoot = document.documentElement;
const blockTheme = (): "dark" | "light" => appearanceRoot.dataset.appearance === "dark" ? "dark" : "light";

const { paragraph, heading, quote, bulletListItem, numberedListItem, checkListItem, codeBlock, table } = defaultBlockSpecs;
const { bold, italic, strike, code } = defaultStyleSpecs;
const schema = BlockNoteSchema.create({
  blockSpecs: { paragraph, heading, quote, bulletListItem, numberedListItem, checkListItem, codeBlock, table },
  styleSpecs: { bold, italic, strike, code },
});
export type NotesBlockEditor = BlockNoteEditor<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>;
const marks = [["bold", "Bold", Bold], ["italic", "Italic", Italic],
  ["strike", "Strikethrough", Strikethrough], ["code", "Inline code", Code]] as const;
const listTools = [["bulletListItem", "Bulleted list", List], ["numberedListItem", "Numbered list", ListOrdered],
  ["checkListItem", "Task list", ListTodo]] as const;
type InlineType = typeof listTools[number][0] | "quote";
// The menu names lists and quotes as their buttons do. BlockNote shows the internal type of a block it has no item for.
const blockNames = new Map<string, string>([...listTools.map(([type, label]) => [type, label] as const), ["quote", "Quote"]]);
const narrowNotes = matchMedia("(max-width: 379px)");
const subscribeNarrow = (callback: () => void) => {
  narrowNotes.addEventListener("change", callback);
  return () => narrowNotes.removeEventListener("change", callback);
};

function NotesFormattingToolbar({ editor }: { editor: NotesBlockEditor }) {
  const { FormattingToolbar } = useComponentsContext()!;
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const moreId = useId();
  const narrow = useSyncExternalStore(subscribeNarrow, () => narrowNotes.matches);
  const { picked, active } = useEditorState({ editor, selector: ({ editor }) => ({
    picked: editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block], active: editor.getActiveStyles(),
  }) });
  const inline = picked.filter(block => Array.isArray(block.content) && block.type !== "codeBlock");
  const current = picked[0].type;
  // A code block or table is only named while the selection is in one. Choosing "Table" for other text would
  // lose it, and so would turning a table into something else.
  const onlyTables = picked.every(block => block.type === "table");
  const items = useMemo(() => {
    type Item = ReturnType<typeof blockTypeSelectItems>[number];
    const own = (type: "codeBlock" | "table", name: string, icon: typeof Table): Item => ({ type, name, icon: icon as Item["icon"] });
    if (onlyTables) return [own("table", "Table", Table)];
    const named = blockTypeSelectItems(editor).filter(item =>
      item.type === "paragraph" || (item.type === "heading" && !item.props?.isToggleable) || blockNames.has(item.type))
      .map(item => ({ ...item, name: blockNames.get(item.type) ?? item.name }));
    return current === "codeBlock" ? [...named, own("codeBlock", "Code block", SquareCode)] : named;
  }, [editor, current, onlyTables]);

  function toggle(type: InlineType) {
    const next = inline.every(block => block.type === type) ? "paragraph" : type;
    editor.focus();
    editor.transact(() => inline.forEach(block => editor.updateBlock(block, { type: next })));
  }

  function insert(type: "codeBlock" | "table") {
    const [block] = editor.insertBlocks([type === "table" ? {
      type, content: { type: "tableContent", headerRows: 1, rows: [{ cells: ["", ""] }, { cells: ["", ""] }] },
    } : { type }], picked[picked.length - 1], "after");
    editor.setTextCursorPosition(block);
    editor.focus();
  }

  function toggleTool(type: InlineType, label: string, Icon: typeof List) {
    return <FormattingToolbar.Button key={type} label={label} mainTooltip={label} icon={<Icon size={16} strokeWidth={1.5} />}
      isDisabled={!inline.length} isSelected={inline.length > 0 && inline.every(block => block.type === type)} onClick={() => toggle(type)} />;
  }

  return (
    <div className="notes-blocks-bar" ref={setAnchor}>
      <Toolbar label="Notes formatting" className="notes-tools notes-blocks-tools" onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        editor.focus();
      }}>
        <PortalElementOverride target={anchor ?? undefined}>
          <div className="notes-inline-tools">
            <BlockTypeSelect items={items} />
            {marks.map(([style, label, Icon]) =>
              <FormattingToolbar.Button key={style} label={label} mainTooltip={label}
                secondaryTooltip={formatKeyboardShortcut(editor.dictionary.formatting_toolbar[style].secondary_tooltip, editor.dictionary.generic.ctrl_shortcut)}
                icon={<Icon size={16} strokeWidth={1.5} />} isDisabled={!inline.length} isSelected={!!active[style]}
                onClick={() => { editor.focus(); editor.toggleStyles({ [style]: true }); }} />)}
            <div className="notes-link-tool"><CreateLinkButton /><Link size={16} strokeWidth={1.5} aria-hidden="true" /></div>
            <NotesTableToolbar editor={editor} anchor={anchor} insert={() => insert("table")} />
            {narrow && <Button variant="ghost" iconOnly icon={<Ellipsis size={16} />} aria-label="More formatting" title="More formatting"
              aria-expanded={more} aria-controls={more ? moreId : undefined} onClick={() => setMore(!more)} />}
          </div>
          {(!narrow || more) && <div id={moreId} className="notes-insert-tools">
            {listTools.map(([type, label, Icon]) => toggleTool(type, label, Icon))}
            {toggleTool("quote", "Quote", Quote)}
            <FormattingToolbar.Button label="Insert code block" mainTooltip="Insert code block" icon={<SquareCode size={16} strokeWidth={1.5} />} onClick={() => insert("codeBlock")} />
          </div>}
        </PortalElementOverride>
      </Toolbar>
    </div>
  );
}

/** Markdown remains the stored format; only real edits write it back. */
export default function NotesBlocks({ id, label, source, readOnly, takeFocus, onChange, onBlur, onExit, onSave, onError, visible }: NotesEditorProps & {
  visible: boolean;
}) {
  const editor = useCreateBlockNote({
    schema,
    // BlockNote otherwise deletes an empty table when all its cells are selected.
    disableExtensions: ["table-keyboard-delete"],
    extensions: [NotesTableTrash],
    links: { isValidLink: notesWebLink },
    domAttributes: { editor: { "aria-label": `Notes for ${label}`, "aria-keyshortcuts": "Escape Alt+F10 Shift+F10 ContextMenu",
      "aria-description": "In a table cell, press Shift+F10 for the table menu." } },
  });
  // The text the blocks currently represent. Undefined while loading.
  const shown = useRef<{ editor: typeof editor; source: string; markdown: string }>(undefined);
  const loading = useRef(true);
  const fallback = useRef<HTMLPreElement>(null);
  const [mode, setMode] = useState<"live" | "lossy" | "source">();
  const [theme, setTheme] = useState(blockTheme);
  const editable = !readOnly && mode === "live";

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(blockTheme()));
    observer.observe(appearanceRoot, { attributeFilter: ["data-appearance"] });
    setTheme(blockTheme());
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!visible || (shown.current?.editor === editor && shown.current.source === source)) return;
    loading.current = true;
    try {
      const original = blockMarkdown(source);
      if (original === undefined) {
        shown.current = undefined;
        setMode("source");
        return;
      }
      const blocks = editor.tryParseMarkdownToBlocks(source);
      editor.transact(tr => {
        tr.setMeta("addToHistory", false); // Undo starts from the loaded text, never from an empty note.
        editor.replaceBlocks(editor.document, blocks.length ? blocks : [{ type: "paragraph" }]);
      });
      const markdown = editor.blocksToMarkdownLossy(editor.document);
      shown.current = { editor, source, markdown };
      setMode(blockMarkdown(markdown) === original ? "live" : "lossy");
    } catch {
      setMode("source");
    } finally {
      loading.current = false;
    }
  }, [editor, source, visible]);

  useEffect(() => {
    if (!visible || !mode || !takeFocus.current) return;
    takeFocus.current = false;
    if (mode === "source") fallback.current?.focus();
    else editor.focus();
  });

  function changed() {
    if (loading.current || !editable || !visible) return;
    try {
      const markdown = editor.blocksToMarkdownLossy(editor.document);
      if (markdown === shown.current?.markdown) return;
      shown.current = { editor, source: markdown, markdown };
      onChange(id, markdown);
    } catch {
      onError("Couldn’t save the block edit as Markdown.");
    }
  }

  return <>
    {mode && mode !== "live" && !readOnly && <p className="notes-lossy" role="status">
      This note uses Markdown that Blocks can’t preserve. Use <strong>Markdown source</strong> to edit it.
    </p>}
    {mode === "source" && <pre ref={fallback} tabIndex={0} className="notes-doc notes-waiting notes-source-fallback">{source}</pre>}
    <div className="notes-doc notes-blocks" data-opaque={mode === "source" || undefined} aria-busy={!mode || undefined}
      onBlur={event => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        const selected = editable && selectedNotesTable(editor.prosemirrorState);
        if (selected) editor.setTextCursorPosition(selected);
        onBlur();
      }}
      onKeyDown={event => {
        if (event.altKey && event.key === "F10" && editable) {
          event.preventDefault();
          event.currentTarget.querySelector<HTMLElement>('.notes-blocks-tools button[tabindex="0"]')?.focus();
          return;
        }
        // BlockNote handles Escape by blurring the editor. Only take over once it leaves focus on the body.
        if (event.key === "Escape" && event.defaultPrevented && !event.nativeEvent.isComposing && document.activeElement === document.body) {
          onExit();
          return;
        }
        if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
        event.preventDefault();
        onSave();
      }}>
      <BlockNoteView editor={editor} editable={editable} theme={theme} formattingToolbar={false} slashMenu={false} tableHandles={false}
        renderEditor={false} onChange={changed}>
        {editable && <NotesFormattingToolbar editor={editor} />}
        <NotesTables editor={editor} loading={!mode} editable={editable}>
          <BlockNoteViewEditor>
            {editable && <SuggestionMenuController triggerCharacter="/" getItems={async query => filterSuggestionItems(
              getDefaultReactSlashMenuItems(editor).filter(item => !("key" in item && typeof item.key === "string" && item.key.startsWith("toggle_"))), query,
            )} />}
          </BlockNoteViewEditor>
        </NotesTables>
      </BlockNoteView>
    </div>
  </>;
}
