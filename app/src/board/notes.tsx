import { Check, ChevronRight, CodeXml, Copy, Download, NotebookPen, NotebookText, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState, type RefObject } from "react";
import { Button } from "../components/instrument/button";
import { downloadFile } from "./files";
import { noteName } from "./board-note";
import type { Board, BoardNode } from "./model";
import type { NotesEditorProps } from "./notes-editor";
import { NotesSourceFallback } from "./notes-source-fallback";
import { linkNotion, NotionFailure, type NotionScope } from "./notion-client";
import { privateNotes } from "./notion-drafts";
import { NotionSectionContent, usePrivateNotes } from "./notion-notes";
import { NotionSourceForm } from "./notion-view";
import type { useDocument } from "./use-document";
import "./notes.css";

/** Wide windows dock notes beside the canvas. Narrow ones use a sheet that covers the tools. */
export const besideCanvas = () => matchMedia("(min-width: 861px)").matches;

const plain = (label: string) => label.replace(/\s+/g, " ").trim() || "Section";
const sourceShortcut = /Mac/.test(navigator.platform) ? "⌘⇧M" : "Ctrl+Shift+M";

export function NoteTab({ filled, open, label, onOpen }: {
  filled: boolean; open: boolean; label: string; onOpen: () => void;
}) {
  const action = filled ? "Notes" : "Add note";
  return (
    <Button variant="ghost" className="note-tab" data-filled={filled || undefined}
      iconOnly icon={filled ? <NotebookText /> : <NotebookPen />}
      aria-label={`${action} for ${plain(label)}`}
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

/** The document of a section or of a floating note. Both use the same editor and Markdown source. */
export function NotesPanel({ board, section, readOnly, takeFocus, takeExport, doc, scope, wait, onSelect, onLeave }: {
  board: Board;
  section: BoardNode;
  readOnly: boolean;
  takeFocus: RefObject<boolean>;
  takeExport: RefObject<boolean>;
  doc: Pick<ReturnType<typeof useDocument>, "sync" | "status" | "conflict" | "write" | "flush" | "fork" | "save" | "setError" | "snapshotForExport" | "switchNotes">;
  scope?: NotionScope;
  wait?: boolean;
  onSelect: (id: string) => void;
  onLeave: (close?: boolean) => void;
}) {
  const heading = useId();
  const [Editor, setEditor] = useState<(props: NotesEditorProps) => React.ReactNode>();
  const [raw, setRaw] = useState(false);
  const [linking, setLinking] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  // A floating note is a document of its own: no Notion page, private draft or section picture.
  const floating = section.type === "note";
  const linked = section.notion?.ref;
  const draft = usePrivateNotes(board.id, section.id, !readOnly && !linked && !floating);
  const showingPrivate = !showBoard && draft.source !== undefined;
  const markdown = !linked && !linking && !showingPrivate;
  const [failed, setFailed] = useState(false);
  const [BlockEditor, setBlockEditor] = useState<typeof import("./notes-blocks").default>();
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; ok: boolean }>();
  const copyTimer = useRef<number>(undefined);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ id: string; error?: string; status?: string }>();
  const result = feedback?.id === section.id ? feedback : undefined;
  const source = section.notes ?? "";
  // Text replaced by another session starts a new block editor, so its undo can't bring the old text back over theirs.
  const text = useRef({ source, remote: doc.sync?.remote, version: 0 });
  if (text.current.source !== source || text.current.remote !== doc.sync?.remote) {
    const { source: before, remote, version } = text.current;
    text.current = { source, remote: doc.sync?.remote, version: before !== source && remote !== doc.sync?.remote ? version + 1 : version };
  }
  const label = floating ? noteName(section) : plain(section.label);
  const path = ancestors(board, section);

  useEffect(() => {
    if (failed || !markdown) return;
    let active = true;
    const onFailure = () => { if (active) setFailed(true); };
    if (raw) void loadEditor().then(module => { if (active) setEditor(() => module.default); }, onFailure);
    else void loadBlocks().then(module => { if (active) setBlockEditor(() => module.default); }, onFailure);
    return () => { active = false; };
  }, [raw, failed, markdown]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  async function link(url: string, signal: AbortSignal) {
    const { ref } = await linkNotion(url, { cloud: scope?.board, signal });
    if (signal.aborted) return;
    const source = doc.snapshotForExport().nodes.find(node => node.id === section.id)?.notes ?? "";
    if (source) {
      try {
        const store = await privateNotes(board.id, section.id, signal);
        const earlier = await store.read();
        if (earlier !== undefined && earlier !== source) {
          throw new Error("This section already has a private draft. Keep it and the board notes separate before linking again.");
        }
        if (signal.aborted) return;
        await store.write(source);
      } catch (error) {
        if (error instanceof NotionFailure) throw error;
        if (!signal.aborted) throw new Error(error instanceof Error && error.message.startsWith("This section already")
          ? error.message : "Couldn’t save the private draft. The board notes haven’t changed.");
        return;
      }
    }
    if (signal.aborted) return;
    if (!doc.switchNotes(board.id, section.id, { ref, source })) throw new Error("Notes changed while linking. Try again.");
    sessions.delete(section.id);
    setRaw(false);
    setLinking(false);
    setShowBoard(false);
  }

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
    if (floating || exporting || showingPrivate || linking) return;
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
  const hint = floating ? "Write a note. The first line is its title."
    : "Why does this section exist? Add decisions, tradeoffs and links.";
  const editorProps = { id: section.id, label, hint, source, readOnly, sessions, takeFocus,
    onChange: doc.write, onBlur: doc.flush, onSave: doc.save, onError: doc.setError };
  return (
    <aside id="section-notes" className="notes" aria-labelledby={heading} onKeyDownCapture={event => {
      if (!markdown || failed || !(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "m" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleSource();
    }} onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (linking) setLinking(false);
      else if (markdown && raw && !failed) toggleSource();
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
          <h2 id={heading}><span className="notes-hidden">{floating ? "Note: " : "Notes: "}</span>{label}</h2>
        </div>
        {markdown && <Button variant="ghost" iconOnly icon={<CodeXml />} pressed={sourceVisible} disabled={failed} aria-label="Markdown source"
          aria-keyshortcuts="Control+Shift+M Meta+Shift+M"
          title={`${raw ? "Show live notes" : "Show Markdown source"} (${sourceShortcut})`} onClick={toggleSource} />}
        {!floating && !showingPrivate && !linking && <Button variant="secondary" className="notes-export" icon={<Download />} aria-label="Export ZIP: Markdown and PNG"
          title="Export Markdown and PNG together" aria-disabled={exporting} onClick={exportZip}>Export ZIP</Button>}
        <Button variant="ghost" iconOnly icon={<X />} aria-label="Close notes" title="Close notes" onClick={() => onLeave(true)} />
      </header>
      {linked && <NotionSectionContent reference={linked} scope={scope} wait={wait} onError={doc.setError}
        onUnlink={readOnly ? undefined : () => { doc.switchNotes(board.id, section.id); setShowBoard(false); }} />}
      {!floating && !linked && !linking && !readOnly && <div className="notion-notes-bar">
        <span>{showingPrivate ? "Private draft · this device only" : "Board notes"}</span>
        {draft.source !== undefined && <Button variant="ghost" onClick={() => { doc.flush(); setShowBoard(!showBoard); }}>
          {showingPrivate ? "Show board notes" : "Show private draft"}
        </Button>}
        {draft.failed && <Button variant="ghost" onClick={draft.retry}>Unlock private draft</Button>}
        <Button variant="ghost" disabled={exporting} onClick={() => { doc.flush(); setLinking(true); }}>Link Notion page</Button>
      </div>}
      {linking && <>
        <NotionSourceForm submit={link} cancel={() => setLinking(false)} reportError={doc.setError} />
        <p className="notion-notes-help">Board notes move to a private draft on this device. Copies already shared aren’t changed. Nothing is published.</p>
      </>}
      {!linked && !linking && showingPrivate && <textarea className="notion-private-notes" aria-label="Private Markdown draft" value={draft.source}
        onChange={event => void draft.write(event.currentTarget.value)?.catch(() => doc.setError("Couldn’t save the private draft on this device."))}
        onCopy={event => event.preventDefault()} onCut={event => event.preventDefault()} onDragStart={event => event.preventDefault()} />}
      {markdown && BlockEditor && <div className="notes-live" hidden={sourceVisible}>
        <BlockEditor key={`${section.id}:${text.current.version}`} {...editorProps} visible={!sourceVisible} onExit={leave} />
      </div>}
      {markdown && sourceVisible && <div className="notes-source-bar">
        <span>Markdown</span>
        {copyFeedback?.id === section.id && <span className="notes-hidden" role="status">{copied ? "Markdown copied" : "Couldn’t copy Markdown"}</span>}
        <Button variant="ghost" icon={copied ? <Check /> : <Copy />} onClick={() => void copySource()}>{copied ? "Copied" : "Copy"}</Button>
      </div>}
      {markdown && failed && <NotesSourceFallback key={section.id} {...editorProps} saved={saved} />}
      {markdown && !failed && raw && Editor && <Editor {...editorProps} onExit={toggleSource} />}
      {markdown && !failed && !(raw ? Editor : BlockEditor) && (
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
        {markdown && <span>{words === 1 ? "1 word" : `${words.toLocaleString()} words`}</span>}
      </footer>
    </aside>
  );
}
