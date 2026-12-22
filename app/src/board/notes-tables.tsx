import { getNodeById } from "@blocknote/core";
import { TableHandlesExtension } from "@blocknote/core/extensions";
import {
  AddButton, ComponentsContext, DeleteButton, TableHandle, TableHandlesController, useBlockNoteEditor,
  useComponentsContext, useExtensionState, type ComponentProps, type TableHandleProps,
} from "@blocknote/react";
import { Menu, type MenuProps } from "@mantine/core";
import { Table, Trash2 } from "lucide-react";
import { closeHistory } from "prosemirror-history";
import { NodeSelection } from "prosemirror-state";
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { NotesBlockEditor } from "./notes-blocks";
import { notesTableAtCaret, notesTableBoundary, selectedNotesTable } from "./notes-table-selection";

function selectTable(editor: NotesBlockEditor, id: string) {
  if (!editor.isEditable) return;
  const node = getNodeById(id, editor.prosemirrorState.doc);
  if (node?.node.firstChild?.type.name !== "table") return;
  editor.transact(tr => tr.setSelection(NodeSelection.create(tr.doc, node.posBeforeNode)).scrollIntoView());
  editor.focus();
}

function deleteTable(editor: NotesBlockEditor, id: string) {
  if (!editor.isEditable) return;
  const block = editor.getBlock(id);
  if (block?.type !== "table") return;
  const next = editor.getNextBlock(id);
  const prev = editor.getPrevBlock(id);
  editor.transact(tr => {
    closeHistory(tr);
    if (block.children.length) {
      editor.replaceBlocks([id], block.children);
      editor.setTextCursorPosition(block.children[0]);
    } else {
      const neighbor = next ?? prev;
      if (neighbor) {
        editor.removeBlocks([id]);
        editor.setTextCursorPosition(neighbor, next ? "start" : "end");
      } else {
        const { insertedBlocks: [paragraph] } = editor.replaceBlocks([id], [{ type: "paragraph" }]);
        editor.setTextCursorPosition(paragraph);
      }
    }
    tr.scrollIntoView();
  });
  editor.transact(tr => closeHistory(tr));
  editor.focus();
}

function tableMenuFit(boundary: Element | undefined): MenuProps["middlewares"] {
  const bounds = { boundary, padding: 8 };
  return { flip: bounds, shift: { ...bounds, crossAxis: true }, size: bounds };
}

// Keep BlockNote's handle, drag and focus behavior; constrain just its Notes dropdowns.
function NotesHandleMenuRoot({ children, onOpenChange, portalElement }: ComponentProps["Generic"]["Menu"]["Root"]) {
  return <Menu position="bottom-start" offset={4} onChange={onOpenChange} returnFocus={false}
    withInitialFocusPlaceholder={false} portalProps={{ target: portalElement ?? undefined }}
    middlewares={tableMenuFit(portalElement?.closest(".notes") ?? undefined)}>
    {children}
  </Menu>;
}

function TableMenuItems({ editor, id, orientation }: { editor: NotesBlockEditor; id: string; orientation?: "row" | "column" }) {
  const { Generic: { Menu: { Item, Divider } } } = useComponentsContext()!;
  return <>
    {orientation === "row" && <>
      <AddButton orientation="row" side="above" />
      <AddButton orientation="row" side="below" />
    </>}
    {orientation === "column" && <>
      <AddButton orientation="column" side="left" />
      <AddButton orientation="column" side="right" />
    </>}
    <Item icon={<Table size={16} />} onClick={() => selectTable(editor, id)}>Select table</Item>
    <Divider />
    {orientation && <DeleteButton orientation={orientation} />}
    <Item className="notes-delete-table" icon={<Trash2 size={16} />} onClick={() => deleteTable(editor, id)}>Delete table</Item>
  </>;
}

function NotesHandleMenu({ orientation }: { orientation?: "row" | "column" }) {
  const editor = useBlockNoteEditor() as NotesBlockEditor;
  const id = useExtensionState(TableHandlesExtension, { selector: state => state?.block.id });
  if (!id || !orientation) return null;
  return <Menu.Dropdown className="bn-table-handle-menu notes-table-menu" aria-label={`${orientation === "row" ? "Row" : "Column"} actions`}>
    <TableMenuItems editor={editor} id={id} orientation={orientation} />
  </Menu.Dropdown>;
}

function NotesTableHandle(props: TableHandleProps) {
  const components = useComponentsContext()!;
  const local = useMemo(() => ({ ...components, Generic: { ...components.Generic,
    Menu: { ...components.Generic.Menu, Root: NotesHandleMenuRoot },
  } }), [components]);
  return <ComponentsContext.Provider value={local}>
    <TableHandle {...props} tableHandleMenu={NotesHandleMenu} />
  </ComponentsContext.Provider>;
}

// The spelling service isn't exposed to the page. Let the browser handle actual
// text hits (including misspellings), not the unused space around the text.
function hitsText(event: MouseEvent, cell: Element) {
  const { clientX: x, clientY: y } = event;
  const caret = document.caretPositionFromPoint?.(x, y);
  const fallback = !caret ? document.caretRangeFromPoint?.(x, y) : null;
  const node = caret?.offsetNode ?? fallback?.startContainer;
  const offset = caret?.offset ?? fallback?.startOffset ?? 0;
  if (!(node instanceof Text) || !cell.contains(node)) return false;
  const range = document.createRange();
  for (const index of [offset - 1, offset]) {
    if (!node.data[index]?.trim()) continue;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    if (Array.from(range.getClientRects()).some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return true;
  }
  return false;
}

type TableMenu = { id: string; x: number; y: number; keyboard: boolean };

export function NotesTables({ editor, editable, loading, children }: {
  editor: NotesBlockEditor; editable: boolean; loading: boolean; children: ReactNode;
}) {
  const [menu, setMenu] = useState<TableMenu>();
  const scroll = useRef<HTMLDivElement>(null);
  const confirmedKey = useRef<string>(undefined);

  function cancelSelection() {
    const id = editable && selectedNotesTable(editor.prosemirrorState);
    if (id) editor.setTextCursorPosition(id);
  }

  function openContextMenu(event: MouseEvent) {
    if (!editable || event.defaultPrevented || event.shiftKey || editor.prosemirrorView.composing) return;
    const cell = (event.target as Element).closest("td, th");
    if (!cell || !editor.prosemirrorView.dom.contains(cell)) return;
    const selection = window.getSelection();
    if ((!selection?.isCollapsed && selection?.toString()) || hitsText(event, cell)) return;
    const id = cell.closest('[data-node-type="blockContainer"]')?.getAttribute("data-id");
    if (!id) return;
    event.preventDefault();
    setMenu({ id, x: event.clientX, y: event.clientY, keyboard: false });
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!editable || event.defaultPrevented || !editor.prosemirrorView.dom.contains(event.target as Node) ||
        event.nativeEvent.isComposing || editor.prosemirrorView.composing || event.keyCode === 229) return;
    const state = editor.prosemirrorState;
    const selected = selectedNotesTable(state);
    const { key, altKey, ctrlKey, metaKey, shiftKey, repeat } = event;
    if (!altKey && !ctrlKey && !metaKey && ((key === "F10" && shiftKey) || key === "ContextMenu")) {
      const id = selected ?? notesTableAtCaret(state);
      if (!id) return;
      const caret = selected ? editor.prosemirrorView.coordsAtPos(state.selection.to, -1)
        : editor.prosemirrorView.coordsAtPos(state.selection.from);
      event.preventDefault();
      event.stopPropagation();
      if (!repeat) setMenu({ id, x: caret.left, y: caret.bottom, keyboard: true });
      return;
    }
    if (key === "Backspace" || key === "Delete") {
      if (!repeat) confirmedKey.current = undefined;
      const boundary = !altKey && !ctrlKey && !metaKey && !shiftKey && notesTableBoundary(state, key === "Backspace" ? -1 : 1);
      if (!selected && !boundary && !(repeat && confirmedKey.current === key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (repeat || altKey || ctrlKey || metaKey || shiftKey) return;
      if (selected) {
        confirmedKey.current = key;
        deleteTable(editor, selected);
      } else if (boundary) selectTable(editor, boundary);
    } else if (selected && key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelSelection();
    } else if (selected && (key === "Tab" || key === "Enter" || key === "Dead" || key.length === 1 && !ctrlKey && !metaKey)) {
      cancelSelection();
    }
  }

  return <div ref={scroll} className="notes-blocks-scroll" data-loading={loading || undefined} onKeyDownCapture={handleKeyDown}
    onContextMenu={openContextMenu} onCompositionStartCapture={cancelSelection}
    onCutCapture={cancelSelection} onPasteCapture={cancelSelection}
    onPointerDownCapture={event => {
      if (editable && event.button === 0 && editor.prosemirrorView.dom.contains(event.target as Node)) cancelSelection();
    }}>
    {children}
    {editable && <TableHandlesController tableHandle={NotesTableHandle} />}
    {editable && menu && <Menu opened onChange={open => { if (!open) setMenu(undefined); }}
      clickOutsideEvents={["mousedown", "touchstart"]} closeOnEscape={false}
      returnFocus={false} withInitialFocusPlaceholder={!menu.keyboard}
      position="bottom-start" offset={4} floatingStrategy="fixed" withinPortal={false}
      middlewares={tableMenuFit(scroll.current?.closest(".notes") ?? undefined)}>
      <Menu.Target>
        <span aria-hidden="true" className="notes-table-pointer" style={{ left: menu.x, top: menu.y }} />
      </Menu.Target>
      <Menu.Dropdown className="bn-table-handle-menu notes-table-menu" aria-label="Table actions" onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        setMenu(undefined);
        editor.focus();
      }}>
        <TableMenuItems editor={editor} id={menu.id} />
      </Menu.Dropdown>
    </Menu>}
  </div>;
}
