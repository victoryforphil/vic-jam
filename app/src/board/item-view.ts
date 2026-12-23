// How a code panel or table presents itself. Each function returns the one patch that makes the change,
// so a switch, a style choice, Hide controls or Collapse is a single undo step, from any control.
import { collapsedHeight, type BoardNode } from "./model.ts";
import { tableSize, type TableStyle } from "./table.ts";
import { fitTable } from "./table-layout.ts";

type Patch = Partial<Omit<BoardNode, "id">>;

export const isSheet = (node: BoardNode) => node.type === "table" && node.view !== "table";
export const isTableView = (node: BoardNode) => node.type === "table" && node.view === "table";
export const tableName = (node: BoardNode) => isTableView(node) ? "Table" : "Sheet";
export const canClean = (node: BoardNode) => node.type === "code" || node.type === "table";
export const canCollapse = (node: BoardNode) => node.type === "code" || isSheet(node);

/** Sheet to Table keeps the width and remembers the Sheet's size. Table to Sheet puts that size back. */
export function viewPatch(node: BoardNode, view: "sheet" | "table"): Patch | undefined {
  if (node.type !== "table" || (view === "table") === (node.view === "table")) return undefined;
  if (view === "table") {
    const height = node.collapsed ?? node.height;
    const fit = fitTable({ cells: node.cells!, header: node.header, width: node.width, tableStyle: node.tableStyle });
    return { view: "table", sheet: { width: node.width, height }, collapsed: undefined, width: fit.width, height: fit.height };
  }
  const sheet = node.sheet;
  return {
    view: undefined, sheet: undefined,
    width: Math.max(tableSize.minWidth, sheet?.width ?? tableSize.width), height: Math.max(tableSize.minHeight, sheet?.height ?? tableSize.height),
  };
}

export function stylePatch(node: BoardNode, change: Partial<TableStyle>): Patch | undefined {
  if (node.type !== "table") return undefined;
  const now = node.tableStyle ?? {}, next = { ...now, ...change };
  if ((next.look ?? "grid") === (now.look ?? "grid") && next.density === now.density && next.align === now.align) return undefined;
  return { tableStyle: next };
}

export const cleanPatch = (node: BoardNode): Patch | undefined =>
  canClean(node) ? { clean: node.clean ? undefined : true } : undefined;

/** Fold to the title bar, or put back the height the item had. A Table has no title bar to fold to. */
export function collapsePatch(node: BoardNode): Patch | undefined {
  if (!canCollapse(node)) return undefined;
  if (node.collapsed !== undefined) return { collapsed: undefined, height: node.collapsed };
  return { collapsed: node.height, height: collapsedHeight };
}
