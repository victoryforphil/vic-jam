import { Blocks, ChevronRight, CodeXml, Download, NotebookPen, NotebookText, X } from "lucide-react";
import { Fragment, useEffect, useId, useState, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { downloadFile } from "./files";
import type { Board, BoardNode } from "./model";
import type { NotesEditorProps } from "./notes-editor";
import type { useDocument } from "./use-document";
import "./notes.css";

/** Wide windows dock notes beside the canvas. Narrow ones use a sheet that covers the tools. */
export const besideCanvas = () => matchMedia("(min-width: 861px)").matches;

const plain = (label: string) => label.replace(/\s+/g, " ").trim() || "Section";

export function NoteTab({ filled, open, label, onOpen }: { filled: boolean; open: boolean; label: string; onOpen: () => void }) {
  const name = `${filled ? "Open" : "Add"} notes for ${plain(label)}`;
  return (
    <button className="note-tab" data-filled={filled || undefined} aria-label={name} title={`${filled ? "Notes" : "Add notes"} (N)`}
      aria-expanded={open} aria-controls={open ? "section-notes" : undefined}
      onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); onOpen(); }}>
      {filled ? <NotebookText aria-hidden="true" /> : <NotebookPen aria-hidden="true" />}
    </button>
  );
}

// Load the editor on first use. Boards without notes never pay for it.
let loaded: Promise<{ default: (props: NotesEditorProps) => React.ReactNode }> | undefined;
const loadEditor = () => loaded ??= import("./notes-editor").catch(error => { loaded = undefined; throw error; });
let loadedBlocks: Promise<{ default: (props: NotesEditorProps) => React.ReactNode }> | undefined;
const loadBlocks = () => loadedBlocks ??= import("./notes-blocks").catch(error => { loadedBlocks = undefined; throw error; });
const MODE = "vic-jam.notes-blocks";
const prefersBlocks = () => { try { return localStorage.getItem(MODE) !== "off"; } catch { return true; } };
// Shared across panel mounts so closing the sidebar keeps each section's undo.
const sessions: NotesEditorProps["sessions"] = new Map();

function ancestors(board: Board, section: BoardNode) {
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  const path: BoardNode[] = [];
  for (let node = section; node.parentId && (node = byId.get(node.parentId)!);) path.unshift(node);
  return path;
}

export function NotesPanel({ board, section, readOnly, takeFocus, doc, onSelect, onLeave }: {
  board: Board;
  section: BoardNode;
  readOnly: boolean;
  takeFocus: RefObject<boolean>;
  doc: Pick<ReturnType<typeof useDocument>, "status" | "conflict" | "write" | "flush" | "fork" | "save" | "setError" | "snapshotForExport">;
  onSelect: (id: string) => void;
  onLeave: (close?: boolean) => void;
}) {
  const heading = useId();
  const [Editor, setEditor] = useState<(props: NotesEditorProps) => React.ReactNode>();
  const [failed, setFailed] = useState(false);
  const [raw, setRaw] = useState(false);
  const [blocks, setBlocks] = useState(prefersBlocks);
  const [BlockEditor, setBlockEditor] = useState<(props: NotesEditorProps) => React.ReactNode>();
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ id: string; error?: string; status?: string }>();
  const result = feedback?.id === section.id ? feedback : undefined;
  const source = section.notes ?? "";
  const label = plain(section.label);
  const path = ancestors(board, section);

  function load() {
    setFailed(false);
    if (blocks) loadBlocks().then(module => setBlockEditor(() => module.default), () => setFailed(true));
    else loadEditor().then(module => setEditor(() => module.default), () => setFailed(true));
  }
  useEffect(load, [blocks]);

  function chooseBlocks(next: boolean) {
    setBlocks(next);
    setRaw(false);
    try { localStorage.setItem(MODE, next ? "on" : "off"); } catch { /* The choice lasts this visit. */ }
  }
  const Shown = blocks ? BlockEditor : Editor;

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

  const words = source.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  const unsaved = doc.status === "Unsaved";
  return (
    <aside id="section-notes" className="notes" aria-labelledby={heading} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      onLeave();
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
        <Button variant="ghost" iconOnly icon={<Blocks />} pressed={blocks} aria-label="Block editor"
          title={blocks ? "Switch to Markdown editor" : "Switch to block editor (trial)"} onClick={() => chooseBlocks(!blocks)} />
        <Button variant="ghost" iconOnly icon={<CodeXml />} pressed={raw} aria-label="Markdown source"
          title={raw ? "Show formatted notes" : "Show Markdown source"} onClick={() => { if (blocks) chooseBlocks(false); setRaw(blocks || !raw); }} />
        <Button variant="secondary" className="notes-export" icon={<Download />} aria-label="Export ZIP: Markdown and PNG"
          title="Export Markdown and PNG together" aria-disabled={exporting} onClick={exportZip}>Export ZIP</Button>
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close notes" title="Close notes" onClick={() => onLeave(true)} />
      </header>
      {Shown ? (
        <Shown key={blocks ? section.id : "markdown"} id={section.id} label={label} source={source} raw={raw} readOnly={readOnly} sessions={sessions} takeFocus={takeFocus}
          onChange={doc.write} onBlur={doc.flush} onExit={onLeave} onSave={doc.save} onError={doc.setError} />
      ) : (
        <div className="notes-doc notes-waiting" aria-busy={!failed}>
          {failed && <p role="alert">Couldn’t load the notes editor. Your notes are safe. <Button onClick={load}>Try again</Button></p>}
          <pre>{source}</pre>
        </div>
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
