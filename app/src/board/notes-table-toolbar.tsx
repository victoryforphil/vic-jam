import { useEditorState } from "@blocknote/react";
import { Menu } from "@mantine/core";
import { ChevronDown, Plus, Table, Trash2 } from "lucide-react";
import { closeHistory } from "prosemirror-history";
import type { Command, EditorState } from "prosemirror-state";
import {
  addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, cellAround, CellSelection,
  deleteColumn, deleteRow, inSameTable, TableMap,
} from "prosemirror-tables";
import { Button } from "../components/instrument/button";
import type { NotesBlockEditor } from "./notes-blocks";
import { selectedNotesTable } from "./notes-table-selection";
import { deleteTable, selectTable, tableMenuFit } from "./notes-tables";

function activeTable(state: EditorState) {
  const id = selectedNotesTable(state);
  if (id) return { id, cell: undefined };
  const { selection } = state;
  const head = selection instanceof CellSelection ? selection.$headCell : cellAround(selection.$head);
  const anchor = selection instanceof CellSelection ? selection.$anchorCell : cellAround(selection.$anchor);
  if (!head || !anchor || !inSameTable(anchor, head)) return;
  const map = TableMap.get(head.node(head.depth - 1));
  return { id: head.node(head.depth - 2).attrs.id as string, cell: head.pos, rows: map.height, columns: map.width };
}

function cellCommand(id: string, command: Command): Command {
  return (state, dispatch, view) => {
    const target = activeTable(state);
    if (target?.id !== id || target.cell === undefined ||
        (command === deleteRow && target.rows === 1) || (command === deleteColumn && target.columns === 1)) return false;
    // Run the same native commands as the drag handles, but scope them to the active cell.
    const cell = new CellSelection(state.doc.resolve(target.cell));
    const context = state.apply(state.tr.setSelection(cell));
    return command(context, dispatch && (tr => dispatch(closeHistory(tr)
      .setSelection(state.selection.map(tr.doc, tr.mapping)))), view);
  };
}

const insertions = [
  ["Insert row above", addRowBefore], ["Insert row below", addRowAfter],
  ["Insert column left", addColumnBefore], ["Insert column right", addColumnAfter],
] as const;
const deletions = [["Delete row", deleteRow], ["Delete column", deleteColumn]] as const;

export function NotesTableToolbar({ editor, anchor, insert }: {
  editor: NotesBlockEditor; anchor: HTMLDivElement | null; insert: () => void;
}) {
  const target = useEditorState({ editor, selector: ({ editor }) => activeTable(editor.prosemirrorState) });
  const id = target?.id;

  function addItems(items: ReadonlyArray<readonly [string, Command]>, destructive = false) {
    if (!id) return null;
    return items.map(([label, command]) => {
      const action = cellCommand(id, command);
      return <Menu.Item key={label} className={destructive ? "notes-delete-table" : undefined}
        disabled={!editor.canExec(action)} onClick={() => {
          if (editor.isEditable && editor.exec(action)) {
            editor.transact(tr => closeHistory(tr));
            editor.focus();
          }
        }}>{label}</Menu.Item>;
    });
  }

  return <Menu position="bottom-start" offset={4} returnFocus={false} portalProps={{ target: anchor ?? undefined }}
    middlewares={tableMenuFit(anchor?.closest(".notes") ?? undefined)}>
    <Menu.Target>
      <Button className="notes-table-tool" variant="ghost" icon={<Table size={16} />} aria-label="Table actions" title="Table actions">
        <span>Table <ChevronDown size={12} aria-hidden="true" /></span>
      </Button>
    </Menu.Target>
    <Menu.Dropdown className="notes-table-menu notes-toolbar-table-menu" aria-label="Table actions" onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      editor.focus();
    }}>
      {id ? <>
        {target.cell !== undefined && <>
          <Menu.Label>Rows and columns</Menu.Label>
          {addItems(insertions)}
          <Menu.Divider />
        </>}
        <Menu.Item onClick={() => selectTable(editor, id)}>Select table</Menu.Item>
        <Menu.Divider />
        {target.cell !== undefined && addItems(deletions, true)}
        <Menu.Item className="notes-delete-table" leftSection={<Trash2 size={15} />}
          onClick={() => deleteTable(editor, id)}>Delete table</Menu.Item>
      </> : <Menu.Item leftSection={<Plus size={15} />} onClick={insert}>Insert table</Menu.Item>}
    </Menu.Dropdown>
  </Menu>;
}
