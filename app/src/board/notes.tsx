import { Check, ChevronRight, CodeXml, Copy, Download, NotebookPen, NotebookText, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { downloadFile } from "./files";
import type { Board, BoardNode } from "./model";
import type { NotesEditorProps } from "./notes-editor";
import { NotesSourceFallback } from "./notes-source-fallback";
import type { useDocument } from "./use-document";
import "./notes.css";

/** Wide windows dock notes beside the canvas. Narrow ones use a sheet that covers the tools. */
export const besideCanvas = () => matchMedia("(min-width: 861px)").matches;

const plain = (label: string) => label.replace(/\s+/g, " ").trim() || "Section";
const sourceShortcut = /Mac/.test(navigator.platform) ? "⌘⇧M" : "Ctrl+Shift+M";

export function NoteTab({ filled, open, iconOnly, label, onOpen }: {
  filled: boolean; open: boolean; iconOnly: boolean; label: string; onOpen: () => void;
}) {
  const action = filled ? "Notes" : "Add note";
  return (
    <Button variant="ghost" className="note-tab" data-filled={filled || undefined}
      icon={filled ? <NotebookText /> : <NotebookPen />} {...(iconOnly ? { iconOnly: true } as const : { children: action })}
      aria-label={`${action} for ${plain(label)}`} title={`${action} (N)`}
      aria-expanded={open} aria-controls={open ? "section-notes" : undefined}
      onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); onOpen(); }} />
  );
}

// Load the editor on first use. Boards without notes never pay for it.
let loaded: Promise<{ default: (props: NotesEditorProps) => React.ReactNode }> | undefined;
const loadEditor = () => loaded ??= import("./notes-editor").catch(error => { loaded = undefined; throw error; });
let loadedBlocks: Promise<typeof import("./notes-blocks")> | undefined;
const loadBlocks = () => loadedBlocks ??= import("./notes-blocks").catch(error => { loadedBlocks = undefined; throw error; });
// Shared across panel mounts so closing the sidebar keeps each section's undo.
const sessions: NotesEditorProps["sessions"] = new Map();

function ancestors(board: Board, section: BoardNode) {
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  const path: BoardNode[] = [];
  for (let node = section; node.parentId && (node = byId.get(node.parentId)!);) path.unshift(node);
  return path;
}

export function NotesPanel({ board, section, readOnly, takeFocus, takeExport, doc, onSelect, onLeave }: {
  board: Board;
  section: BoardNode;
  readOnly: boolean;
  takeFocus: RefObject<boolean>;
  takeExport: RefObject<boolean>;
  doc: Pick<ReturnType<typeof useDocument>, "status" | "conflict" | "write" | "flush" | "fork" | "save" | "setError" | "snapshotForExport">;
  onSelect: (id: string) => void;
  onLeave: (close?: boolean) => void;
}) {
  const heading = useId();
  const [Editor, setEditor] = useState<(props: NotesEditorProps) => React.ReactNode>();
  const [raw, setRaw] = useState(false);
  const [failed, setFailed] = useState(false);
  const [BlockEditor, setBlockEditor] = useState<typeof import("./notes-blocks").default>();
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; ok: boolean }>();
  const copyTimer = useRef<number>(undefined);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ id: string; error?: string; status?: string }>();
  const result = feedback?.id === section.id ? feedback : undefined;
  const source = section.notes ?? "";
  const label = plain(section.label);
  const path = ancestors(board, section);

  useEffect(() => {
    if (failed) return;
    let active = true;
    const onFailure = () => { if (active) setFailed(true); };
    if (raw) void loadEditor().then(module => { if (active) setEditor(() => module.default); }, onFailure);
    else void loadBlocks().then(module => { if (active) setBlockEditor(() => module.default); }, onFailure);
    return () => { active = false; };
  }, [raw, failed]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  function toggleSource() {
    doc.flush();
    setCopyFeedback(undefined);
    takeFocus.current = true;
    setRaw(!raw);
  }

  async function copySource() {
    let ok = false;
    try {
      const latest = doc.snapshotForExport().nodes.find(node => node.id === section.id)?.notes ?? "";
      await navigator.clipboard.writeText(latest);
      ok = true;
    } catch { /* Leave the source selectable when clipboard access is unavailable. */ }
    setCopyFeedback({ id: section.id, ok });
    clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyFeedback(undefined), 1500);
  }

  async function exportZip() {
    if (exporting) return;
    const { id } = section;
    setExporting(true);
    setFeedback(undefined);
    try {
      // Capture before loading the exporter or awaiting asset reads.
      const snapshot = doc.snapshotForExport();
      const { sectionMarkdownBundle } = await import("./markdown-export");
      const { name, contents } = await sectionMarkdownBundle(snapshot, id);
      if (await downloadFile(name, contents)) setFeedback({ id, status: "ZIP ready · extract both files together" });
    } catch (error) {
      setFeedback({ id, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setExporting(false);
    }
  }

  // The command palette opens the panel, then asks for its export.
  useEffect(() => {
    if (!takeExport.current) return;
    takeExport.current = false;
    if (!exporting) void exportZip();
  });

  const words = source.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  const unsaved = doc.status === "Unsaved";
  const copied = copyFeedback?.id === section.id && copyFeedback.ok;
  const sourceVisible = raw || failed;
  const saved = doc.status === "Saved locally" || doc.status === "Saved to cloud";
  const leave = () => onLeave(true);
  const editorProps = { id: section.id, label, source, readOnly, sessions, takeFocus,
    onChange: doc.write, onBlur: doc.flush, onSave: doc.save, onError: doc.setError };
  return (
    <aside id="section-notes" className="notes" aria-labelledby={heading} onKeyDownCapture={event => {
      if (failed || !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "m" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleSource();
    }} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (raw && !failed) toggleSource();
      else leave();
    }}>
      <header>
        <div className="notes-title">
          {path.length > 0 && <nav aria-label="Enclosing sections">
            {path.map((node, index) => <Fragment key={node.id}>
              {index > 0 && <ChevronRight aria-hidden="true" />}
              <button title={`Notes for ${plain(node.label)}`} onClick={() => onSelect(node.id)}>{plain(node.label)}</button>
            </Fragment>)}
          </nav>}
          <h2 id={heading}><span className="notes-hidden">Notes: </span>{label}</h2>
        </div>
        <Button variant="ghost" iconOnly icon={<CodeXml />} pressed={sourceVisible} disabled={failed} aria-label="Markdown source"
          aria-keyshortcuts="Control+Shift+M Meta+Shift+M"
          title={`${raw ? "Show live notes" : "Show Markdown source"} (${sourceShortcut})`} onClick={toggleSource} />
        <Button variant="secondary" className="notes-export" icon={<Download />} aria-label="Export ZIP: Markdown and PNG"
          title="Export Markdown and PNG together" aria-disabled={exporting} onClick={exportZip}>Export ZIP</Button>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close notes" title="Close notes" onClick={() => onLeave(true)} />
      </header>
      {BlockEditor && <div className="notes-live" hidden={sourceVisible}>
        <BlockEditor key={section.id} {...editorProps} visible={!sourceVisible} onExit={leave} />
      </div>}
      {sourceVisible && <div className="notes-source-bar">
        <span>Markdown</span>
        {copyFeedback?.id === section.id && <span className="notes-hidden" role="status">{copied ? "Markdown copied" : "Couldn’t copy Markdown"}</span>}
        <Button variant="ghost" icon={copied ? <Check /> : <Copy />} onClick={() => void copySource()}>{copied ? "Copied" : "Copy"}</Button>
      </div>}
      {failed && <NotesSourceFallback key={section.id} {...editorProps} saved={saved} />}
      {!failed && raw && Editor && <Editor {...editorProps} onExit={toggleSource} />}
      {!failed && !(raw ? Editor : BlockEditor) && (
        <div className="notes-doc notes-waiting" aria-busy="true"><pre>{source}</pre></div>
      )}
      {unsaved && (
        <div className="notes-unsaved" role="alert">
          {doc.conflict ? <>
            <p><strong>This board changed in another tab.</strong> Your version isn’t saved. Keep it as a separate draft and both stay available in Drafts.</p>
            <Button variant="primary" onClick={doc.fork}>Keep mine as a new draft</Button>
          </> : <>
            <p><strong>Couldn’t save on this device.</strong> Save a JSON copy to keep these notes.</p>
            <Button variant="primary" onClick={doc.save}>Save JSON</Button>
          </>}
        </div>
      )}
      {result?.error && <p className="notes-export-error" role="alert"><strong>ZIP not exported.</strong> {result.error}</p>}
      <footer>
        <span role="status">
          {readOnly ? "View only" : unsaved ? "Not saved" : doc.status}
          {exporting ? " · Preparing ZIP…" : result?.status && ` · ${result.status}`}
        </span>
        <span>{words === 1 ? "1 word" : `${words.toLocaleString()} words`}</span>
      </footer>
    </aside>
  );
}
