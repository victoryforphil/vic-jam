import { tableFits, tableLimitMessage, applyTableAction, clampSelection, type TableAction } from "./table.ts";
import { tableKey, tableSelection } from "./table-view.ts";
import type { Board, Edit } from "./model.ts";

type Document = {
  flush: () => void;
  readonly current: Board;
  commit: (...edits: Edit[]) => boolean | undefined;
  setError: (message: string) => void;
};

/**
 * Change a table's rows, columns or cells where the selection is. One call is one undo step.
 * The panel's buttons, its keys, the context menu and the command palette all come through here.
 */
export function runTableAction(doc: Document, boardId: string, id: string, action: TableAction, cloud: boolean) {
  // Text still being typed lands first, so the action sees the cells as they are.
  doc.flush();
  const board = doc.current;
  const node = board.nodes.find(item => item.id === id && item.type === "table");
  if (board.id !== boardId || !node?.cells) return false;
  const key = tableKey(boardId, id);
  const result = applyTableAction({ cells: node.cells, header: !!node.header, align: node.tableStyle?.align,
    selection: clampSelection(node.cells, tableSelection.get(key)) }, action);
  if ("refuse" in result) {
    doc.setError(result.refuse);
    return false;
  }
  if (!result.changed) return true;
  if (!tableFits(board, id, result.cells, cloud)) {
    doc.setError(tableLimitMessage);
    return false;
  }
  // A Table's size follows its cells. The board derives it, so it lands in this same step.
  const alignChanged = result.align !== node.tableStyle?.align;
  const patch = { cells: result.cells, header: result.header ? true as const : undefined,
    ...(alignChanged && { tableStyle: { ...node.tableStyle, align: result.align } }) };
  if (!doc.commit({ type: "updateNode", id, patch })) return false;
  tableSelection.set(key, result.selection);
  return true;
}
