import "@blocknote/mantine/style.css";
import { BlockNoteView } from "@blocknote/mantine";
import {
  BasicTextStyleButton, BlockNoteViewEditor, BlockTypeSelect, CreateLinkButton, PortalElementOverride,
  blockTypeSelectItems, useBlockNoteEditor, useComponentsContext, useCreateBlockNote, useEditorState,
} from "@blocknote/react";
import { Ellipsis, List, ListOrdered, ListTodo, Quote, SquareCode, Table } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../components/instrument/button";
import { Toolbar, ToolbarSeparator } from "../components/instrument/toolbar";
import type { NotesEditorProps } from "./notes-editor";
import "./notes-blocks.css";

const appearanceRoot = document.documentElement;
const blockTheme = (): "dark" | "light" => appearanceRoot.dataset.appearance === "dark" ? "dark" : "light";

/** Ignore differences that are only Markdown spelling, not content. */
const normal = (text: string) => text.replace(/\r\n?/g, "\n").split("\n")
  .map(line => line.trimEnd().replace(/^(\s*)[*+-]\s+/, "$1- ").replace(/^(\s*\d+\.)\s+/, "$1 ")
    .replace(/^\|.*\|$/, row => row.replace(/\s*\|\s*/g, "|").replace(/-{3,}/g, "---")))
  .filter(Boolean).join("\n");

const marks = ["bold", "italic", "strike", "code"] as const;
const listTools = [["bulletListItem", "Bulleted list", List], ["numberedListItem", "Numbered list", ListOrdered],
  ["checkListItem", "Task list", ListTodo]] as const;
type InlineType = typeof listTools[number][0] | "quote";
const narrowNotes = matchMedia("(max-width: 379px)");
const subscribeNarrow = (callback: () => void) => {
  narrowNotes.addEventListener("change", callback);
  return () => narrowNotes.removeEventListener("change", callback);
};

function NotesFormattingToolbar() {
  const editor = useBlockNoteEditor();
  const { FormattingToolbar } = useComponentsContext()!;
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const moreId = useId();
  const narrow = useSyncExternalStore(subscribeNarrow, () => narrowNotes.matches);
  const picked = useEditorState({ editor, selector: ({ editor }) =>
    editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block] });
  const inline = picked.filter(block => Array.isArray(block.content) && block.type !== "codeBlock");
  const items = useMemo(() => blockTypeSelectItems(editor).filter(item =>
    item.type === "paragraph" || (item.type === "heading" && !item.props?.isToggleable)), [editor]);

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
    return <FormattingToolbar.Button key={type} label={label} mainTooltip={label} icon={<Icon size={16} />}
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
          <BlockTypeSelect items={items} />
          {marks.map(style => <BasicTextStyleButton key={style} basicTextStyle={style} />)}
          <CreateLinkButton />
          {narrow && <Button variant="ghost" iconOnly icon={<Ellipsis />} aria-label="More formatting" title="More formatting"
            aria-expanded={more} aria-controls={more ? moreId : undefined} onClick={() => setMore(!more)} />}
          {(!narrow || more) && <div id={moreId} className="notes-block-tools">
            <ToolbarSeparator />
            {listTools.map(([type, label, Icon]) => toggleTool(type, label, Icon))}
            <ToolbarSeparator />
            {toggleTool("quote", "Quote", Quote)}
            <FormattingToolbar.Button label="Insert code block" mainTooltip="Insert code block" icon={<SquareCode size={16} />} onClick={() => insert("codeBlock")} />
            <FormattingToolbar.Button label="Insert table" mainTooltip="Insert table" icon={<Table size={16} />} onClick={() => insert("table")} />
          </div>}
        </PortalElementOverride>
      </Toolbar>
    </div>
  );
}

/** BlockNote trial. Markdown stays the stored format; only real edits write it back. */
export default function NotesBlocks({ id, label, source, readOnly, takeFocus, onChange, onBlur, onExit, onSave, onError, visible }: NotesEditorProps & {
  visible: boolean;
}) {
  const editor = useCreateBlockNote({
    domAttributes: { editor: { "aria-label": `Notes for ${label}`, "aria-keyshortcuts": "Escape Alt+F10" } },
  });
  // The text the blocks currently represent. Undefined while loading.
  const shown = useRef<{ editor: typeof editor; source: string; markdown: string }>(undefined);
  const loading = useRef(true);
  const [lossy, setLossy] = useState<boolean>();
  const [theme, setTheme] = useState(blockTheme);
  const editable = !readOnly && lossy === false;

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
      const blocks = editor.tryParseMarkdownToBlocks(source);
      editor.replaceBlocks(editor.document, blocks.length ? blocks : [{ type: "paragraph" }]);
      const markdown = editor.blocksToMarkdownLossy(editor.document);
      shown.current = { editor, source, markdown };
      setLossy(normal(markdown) !== normal(source));
    } catch {
      setLossy(true);
    } finally {
      loading.current = false;
    }
  }, [editor, source, visible]);

  useEffect(() => {
    if (!visible || lossy === undefined || !takeFocus.current) return;
    takeFocus.current = false;
    editor.focus();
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
    {lossy && !readOnly && <p className="notes-lossy" role="status">
      Blocks can’t keep all of this note’s Markdown, so it is view only here. Switch to Markdown to edit.
    </p>}
    <div className="notes-doc notes-blocks" aria-busy={lossy === undefined || undefined}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onBlur(); }}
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
      <BlockNoteView editor={editor} editable={editable} theme={theme} formattingToolbar={false} renderEditor={false}
        onChange={changed}>
        {editable && <NotesFormattingToolbar />}
        <div className="notes-blocks-scroll" data-loading={lossy === undefined || undefined}><BlockNoteViewEditor /></div>
      </BlockNoteView>
    </div>
  </>;
}
