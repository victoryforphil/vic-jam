import { useSyncExternalStore } from "react";
import { clampSelection, type Cells, type Selection } from "./table.ts";

// Which cells are selected is interface state, kept apart from the board so it never becomes an undo step.
// A store rather than component state lets the palette, the context menu and the panel's own buttons share it.
const origin: Selection = { anchor: { row: 0, column: 0 }, focus: { row: 0, column: 0 } };
const views = new Map<string, Selection>();
const listeners = new Set<() => void>();

export const tableKey = (boardId: string, id: string) => `${boardId}:${id}`;
export const tableSelection = {
  get: (key: string) => views.get(key) ?? origin,
  set(key: string, selection: Selection) {
    views.set(key, selection);
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** The selection, kept inside the table as rows and columns come and go. */
export function useTableSelection(key: string, cells: Cells) {
  const stored = useSyncExternalStore(tableSelection.subscribe, () => tableSelection.get(key));
  return clampSelection(cells, stored);
}
