import { NotebookPen, NotebookText, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { noteName, noteTitle, noteViewNames, noteViews, type NoteView } from "./board-note";
import { ItemBar } from "./item-tools";
import type { BoardNode } from "./model";
import "./note-card.css";

type DocumentProps = { source: string; onError: (message: string) => void };

// Load the Markdown reader with the first document. Boards without one never pay for it.
let loaded: Promise<ComponentType<DocumentProps>> | undefined;
const loadDocument = () => loaded ??= import("./note-document").then(module => module.NoteDocument as ComponentType<DocumentProps>,
  error => { loaded = undefined; throw error; });

function Reader(props: DocumentProps) {
  const [Document, setDocument] = useState<ComponentType<DocumentProps>>();
  useEffect(() => {
    let active = true;
    loadDocument().then(component => { if (active) setDocument(() => component); }, () => {});
    return () => { active = false; };
  }, []);
  return Document ? <Document {...props} /> : <pre className="note-plain">{props.source}</pre>;
}

/** A floating note on the board. The text is read-only here and always comes from the note's own Markdown. */
export function NoteCard({ node, selected, open, readOnly, onOpen, onLeave, onError }: {
  node: BoardNode; selected: boolean; open: boolean; readOnly: boolean;
  onOpen: () => void; onLeave: () => void; onError: (message: string) => void;
}) {
  const source = node.notes ?? "", filled = !!source.trim(), name = noteName(node);
  const Glyph = filled ? NotebookText : NotebookPen;
  const pin = node.pinnedTo && <Pin className="note-pin" aria-hidden="true" />;
  // On an editable board the item itself takes the press, so the same press can drag it. Viewers get a real button.
  const button = {
    "aria-label": `Open note: ${name}`, "aria-expanded": open, "aria-controls": open ? "section-notes" : undefined,
    onPointerDown: (event: React.PointerEvent) => { event.preventDefault(); event.stopPropagation(); },
    onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
    onClick: (event: React.MouseEvent) => { event.stopPropagation(); onOpen(); },
  };
  if (node.view !== "document") {
    const content = <><Glyph aria-hidden="true" />{node.view === "title" && <span className="note-title" data-empty={!noteTitle(source) || undefined}>{name}</span>}{pin}</>;
    const look = { className: "note-card", "data-view": node.view, "data-open": open || undefined, title: name };
    return readOnly ? <button type="button" {...look} {...button}>{content}</button> : <div {...look}>{content}</div>;
  }
  return <div className="note-card" data-view="document" data-open={open || undefined}>
    <div className="note-head">
      <Glyph aria-hidden="true" /><span>Note</span>{pin}
      <Button variant="ghost" iconOnly icon={readOnly ? <NotebookText /> : <Pencil />} title={readOnly ? "Open note" : "Edit note (Enter)"} {...button} />
    </div>
    <div className="note-scroll" data-note-scroll={selected || readOnly ? "selected" : undefined} tabIndex={selected || readOnly ? 0 : -1}
      role="region" aria-label={`Text of ${name}`}
      onPointerDown={event => {
        // A press on the scroll bar scrolls. Anywhere else it selects or drags the note.
        const { offsetX, offsetY } = event.nativeEvent, { clientWidth, clientHeight } = event.currentTarget;
        if (readOnly || event.target === event.currentTarget && (offsetX >= clientWidth || offsetY >= clientHeight)) event.stopPropagation();
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.key !== "Escape" && event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Enter") onOpen();
        else onLeave();
      }}>
      {filled ? <Reader source={source} onError={onError} />
        : <p className="note-empty">{readOnly ? "Empty note" : "Empty note. Press Enter to write."}</p>}
    </div>
  </div>;
}

/** The bar of a selected note: how it shows, its text, and what it moves with. */
export function NoteTools({ node, host, pinning, onView, onOpen, onPin, onDelete, onHistory, onReturn }: {
  node: BoardNode;
  /** The name of the item the note is pinned to. */
  host?: string;
  pinning: boolean;
  onView: (view: NoteView) => void;
  onOpen: () => void;
  /** Starts or cancels choosing an item, or unpins. */
  onPin: () => void;
  onDelete: () => void;
  onHistory: (redo: boolean) => void;
  onReturn: () => void;
}) {
  return <ItemBar label="Note actions" onHistory={onHistory}>
    <span className="item-view" onClick={event => { if (event.detail) onReturn(); }}>
      <SegmentedControl<NoteView> label="Show as" size="sm" value={node.view as NoteView} onChange={onView}
        choices={noteViews.map(value => ({ value, label: noteViewNames[value] }))} />
    </span>
    <span className="item-rule" aria-hidden="true" />
    <Button variant="ghost" icon={<Pencil />} className="item-clean" aria-label="Edit note" title="Edit note (Enter)" onClick={onOpen}>Edit</Button>
    <Button variant="ghost" icon={host ? <PinOff /> : <Pin />} className="item-clean" pressed={pinning || undefined}
      aria-label={host ? `Unpin from ${host}` : "Pin to an item"}
      title={host ? `Pinned to ${host}. Unpin to move on its own.` : "Choose an item for this note to move with"}
      onClick={event => { onPin(); if (event.detail) onReturn(); }}>{host ? "Unpin" : "Pin to…"}</Button>
    <span className="item-rule" aria-hidden="true" />
    <Button variant="ghost" iconOnly icon={<Trash2 />} title="Delete" aria-label="Delete" onClick={onDelete} />
  </ItemBar>;
}
