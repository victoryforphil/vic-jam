import "@blocknote/mantine/style.css";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { useEffect, useRef, useState } from "react";
import type { NotesEditorProps } from "./notes-editor";
import "./notes-blocks.css";

const appearanceRoot = document.documentElement;
const blockTheme = (): "dark" | "light" => appearanceRoot.dataset.appearance === "dark" ? "dark" : "light";

/** Ignore differences that are only Markdown spelling, not content. */
const normal = (text: string) => text.replace(/\r\n?/g, "\n").split("\n")
  .map(line => line.trimEnd().replace(/^(\s*)[*+-]\s+/, "$1- ").replace(/^(\s*\d+\.)\s+/, "$1 ")
    .replace(/^\|.*\|$/, row => row.replace(/\s*\|\s*/g, "|").replace(/-{3,}/g, "---")))
  .filter(Boolean).join("\n");

/** BlockNote trial. Markdown stays the stored format; only real edits write it back. */
export default function NotesBlocks({ id, label, source, readOnly, takeFocus, onChange, onBlur, onExit, onSave }: NotesEditorProps) {
  const editor = useCreateBlockNote({
    domAttributes: { editor: { "aria-label": `Notes for ${label}` } },
  });
  // The text the blocks currently represent. Undefined while loading.
  const shown = useRef<string>(undefined);
  const loading = useRef(true);
  const [lossy, setLossy] = useState(false);
  const [theme, setTheme] = useState(blockTheme);

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(blockTheme()));
    observer.observe(appearanceRoot, { attributeFilter: ["data-appearance"] });
    setTheme(blockTheme());
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (source === shown.current) return;
    let stale = false;
    loading.current = true;
    void (async () => {
      const blocks = await editor.tryParseMarkdownToBlocks(source);
      if (stale) return;
      editor.replaceBlocks(editor.document, blocks.length ? blocks : [{ type: "paragraph" }]);
      const back = await editor.blocksToMarkdownLossy(editor.document);
      if (stale) return;
      shown.current = source;
      setLossy(normal(back) !== normal(source));
      // Let the change events from loading pass before edits count.
      setTimeout(() => { if (!stale) loading.current = false; });
    })();
    return () => { stale = true; };
  }, [source]);

  useEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    editor.focus();
  });

  async function changed() {
    if (loading.current || lossy || readOnly) return;
    const next = await editor.blocksToMarkdownLossy(editor.document);
    shown.current = next;
    onChange(id, next);
  }

  return <>
    {lossy && !readOnly && <p className="notes-lossy" role="status">
      Blocks can’t keep all of this note’s Markdown, so it is view only here. Switch to Markdown to edit.
    </p>}
    <div className="notes-doc notes-blocks" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onBlur(); }}
      onKeyDown={event => {
        // BlockNote handles Escape by blurring the editor. Only take over once it leaves focus on the body.
        if (event.key === "Escape" && event.defaultPrevented && !event.nativeEvent.isComposing && document.activeElement === document.body) {
          onExit();
          return;
        }
        if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s") return;
        event.preventDefault();
        onSave();
      }}>
      <BlockNoteView editor={editor} editable={!readOnly && !lossy} theme={theme} onChange={() => void changed()} />
    </div>
  </>;
}
