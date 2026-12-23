import { AlignCenter, AlignLeft, AlignRight, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, PanelTop, Trash2 } from "lucide-react";
import type { TableAction } from "./table";

/** What the context menu and the command palette offer on a selected table. */
export const tableCommands: { label: string; action: TableAction; icon: typeof Trash2; keywords: string; shortcut?: string; view?: "table" }[] = [
  { label: "Insert row above", action: { type: "insertRow", where: "above" }, icon: BetweenHorizontalStart, keywords: "add new line", shortcut: "Alt Shift ↑" },
  { label: "Insert row below", action: { type: "insertRow", where: "below" }, icon: BetweenHorizontalEnd, keywords: "add new line", shortcut: "Alt Shift ↓" },
  { label: "Insert column left", action: { type: "insertColumn", where: "left" }, icon: BetweenVerticalStart, keywords: "add new field", shortcut: "Alt Shift ←" },
  { label: "Insert column right", action: { type: "insertColumn", where: "right" }, icon: BetweenVerticalEnd, keywords: "add new field", shortcut: "Alt Shift →" },
  { label: "Delete row", action: { type: "deleteRows" }, icon: Trash2, keywords: "remove line", shortcut: "Alt Shift ⌫" },
  { label: "Delete column", action: { type: "deleteColumns" }, icon: Trash2, keywords: "remove field" },
  { label: "Clear cells", action: { type: "clear" }, icon: Trash2, keywords: "empty erase", shortcut: "Del" },
  { label: "Toggle header row", action: { type: "header", on: true }, icon: PanelTop, keywords: "title heading first row" },
  { label: "Align column left", action: { type: "align", to: "left" }, icon: AlignLeft, keywords: "text alignment", view: "table" },
  { label: "Align column center", action: { type: "align", to: "center" }, icon: AlignCenter, keywords: "text alignment middle", view: "table" },
  { label: "Align column right", action: { type: "align", to: "right" }, icon: AlignRight, keywords: "text alignment", view: "table" },
];
