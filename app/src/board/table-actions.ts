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
  const result = applyTableAction({ cells: node.cells, header: !!node.header, selection: clampSelection(node.cells, tableSelection.get(key)) }, action);
  if ("refuse" in result) {
    doc.setError(result.refuse);
    return false;
  }
  if (!result.changed) return true;
  if (!tableFits(board, id, result.cells, cloud)) {
    doc.setError(tableLimitMessage);
    return false;
  }
  if (!doc.commit({ type: "updateNode", id, patch: { cells: result.cells, header: result.header ? true : undefined } })) return false;
  tableSelection.set(key, result.selection);
  return true;
}
