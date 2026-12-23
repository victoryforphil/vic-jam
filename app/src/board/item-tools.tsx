import { AlignCenter, AlignLeft, AlignRight, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, ChevronDown, Eye, PanelTopClose, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { ClearPopover } from "./clear-popover";
import { isTableView } from "./item-view";
import type { BoardNode } from "./model";
import { rangeOf, tableLooks, type TableAction, type TableAlign, type TableLook, type TableStyle } from "./table";
import { tableKey, useTableSelection } from "./table-view";
import "./item-tools.css";

export const lookNames: Record<TableLook, string> = { grid: "Grid", rows: "Rows", minimal: "Minimal", banded: "Banded" };

// Each look in miniature, drawn with the rules and fills it puts on the table.
const lookArt: Record<TableLook, ReactNode> = {
  grid: <><path d="M1 1h38v24H1zM1 9h38M1 17h38M14 1v24M27 1v24" /><path d="M1 1h38v8H1z" className="look-fill" /></>,
  rows: <><path d="M1 9h38M1 17h38M1 25h38" /><path d="M1 1h38v8H1z" className="look-fill" /></>,
  minimal: <><path d="M1 9h38" /><path d="M4 5h9M17 5h9M4 14h7M17 14h10M4 21h9M17 21h6" className="look-text" /></>,
  banded: <><path d="M1 1h38v8H1z" className="look-fill look-strong" /><path d="M1 17h38v8H1z" className="look-fill" /></>,
};

type Props = {
  node: BoardNode;
  boardId: string;
  onView: (view: "sheet" | "table") => void;
  onStyle: (change: Partial<TableStyle>) => void;
  onAction: (action: TableAction) => void;
  onClean: () => void;
  onDelete: () => void;
  onHistory: (redo: boolean) => void;
  /** After a pointer press the keyboard goes back to the cells or the canvas. Keyboard users stay on the control. */
  onReturn: (to: "cells" | "canvas") => void;
};

/** The bar of one selected item, with undo that works from inside it. */
export function ItemBar({ label, onHistory, children }: { label: string; onHistory: (redo: boolean) => void; children: ReactNode }) {
  return <div className="item-tools" role="group" aria-label={label} onMouseDown={event => {
    // Leaving an open cell saves it, which can resize the table and move this bar out from under the press.
    // Keep the focus until the click lands.
    if (!(event.target as Element).closest("[popover]")) event.preventDefault();
  }} onKeyDown={event => {
    // Undo works from the bar and its menu, as it does on the canvas.
    if (!(event.metaKey || event.ctrlKey) || event.altKey || !/^[zy]$/i.test(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    onHistory(event.key.toLowerCase() === "y" || event.shiftKey);
  }}>{children}</div>;
}

/** The actions bar of a selected code panel, Sheet or Table. A clean item offers only the way back. */
export function ItemTools(props: Props) {
  const { node, onClean, onDelete, onHistory, onReturn } = props;
  return <ItemBar label="Panel actions" onHistory={onHistory}>
    {node.type === "table" && !node.clean && <TableTools {...props} />}
    <Button variant="ghost" icon={node.clean ? <Eye /> : <PanelTopClose />} className="item-clean"
      aria-label={node.clean ? "Show controls" : "Hide controls"}
      title={node.clean ? "Show the editing controls" : "Hide the editing controls and show only the content"}
      onClick={event => { onClean(); if (event.detail) onReturn("canvas"); }}>{node.clean ? "Show controls" : "Hide controls"}</Button>
    <span className="item-rule" aria-hidden="true" />
    <Button variant="ghost" iconOnly icon={<Trash2 />} title="Delete" aria-label="Delete" onClick={onDelete} />
  </ItemBar>;
}

function TableTools({ node, boardId, onView, onStyle, onAction, onReturn }: Props) {
  const table = isTableView(node), cells = node.cells!, header = !!node.header;
  const range = rangeOf(useTableSelection(tableKey(boardId, node.id), cells));
  const look = node.tableStyle?.look ?? "grid", align = node.tableStyle?.align?.[range.left] ?? "left";
  const tool = (label: string, icon: ReactNode, action: TableAction, keys?: string) =>
    <Button variant="ghost" iconOnly icon={icon} title={keys ? `${label} (${keys})` : label} aria-label={label}
      onClick={event => { onAction(action); if (event.detail) onReturn("cells"); }} />;
  // Alignment covers the columns of the selected cells. Number them, since a Table shows no column letters.
  const columns = range.left === range.right ? `Align column ${range.left + 1}` : `Align columns ${range.left + 1}–${range.right + 1}`;
  return <>
    <span className="item-view" onClick={event => { if (event.detail) onReturn("canvas"); }}>
      <SegmentedControl<"sheet" | "table"> label="View" size="sm" value={table ? "table" : "sheet"} onChange={onView}
        choices={[{ value: "sheet", label: "Sheet" }, { value: "table", label: "Table" }]} />
    </span>
    {table && <>
      <span className="item-rule" aria-hidden="true" />
      <div className="item-group" role="group" aria-label="Row">
        {tool("Insert row above", <BetweenHorizontalStart />, { type: "insertRow", where: "above" }, "Alt+Shift+↑")}
        {tool("Insert row below", <BetweenHorizontalEnd />, { type: "insertRow", where: "below" }, "Alt+Shift+↓")}
        {tool("Delete row", <RemoveRow />, { type: "deleteRows" }, "Alt+Shift+Backspace")}
      </div>
      <div className="item-group" role="group" aria-label="Column">
        {tool("Insert column left", <BetweenVerticalStart />, { type: "insertColumn", where: "left" }, "Alt+Shift+←")}
        {tool("Insert column right", <BetweenVerticalEnd />, { type: "insertColumn", where: "right" }, "Alt+Shift+→")}
        {tool("Delete column", <RemoveColumn />, { type: "deleteColumns" }, "Ctrl+Alt+Shift+Backspace")}
      </div>
      <span className="item-rule" aria-hidden="true" />
      <div className="item-style">
        <ClearPopover label="Table style" icon={<span className="item-style-trigger"><Look look={look} /><ChevronDown size={12} aria-hidden="true" /></span>}>
          <div className="table-style">
            <div className="table-looks" role="group" aria-label="Look">
              {tableLooks.map(value => <Button key={value} variant="ghost" pressed={value === look} onClick={() => onStyle({ look: value })}>
                <Look look={value} />{lookNames[value]}
              </Button>)}
            </div>
            <div className="table-style-row"><span>Header row</span>
              <SegmentedControl label="Header row" size="sm" value={header ? "on" : "off"} onChange={value => onAction({ type: "header", on: value === "on" })}
                choices={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} /></div>
            <div className="table-style-row"><span>Spacing</span>
              <SegmentedControl label="Spacing" size="sm" value={node.tableStyle?.density ?? "comfortable"}
                onChange={value => onStyle({ density: value === "compact" ? "compact" : undefined })}
                choices={[{ value: "comfortable", label: "Roomy" }, { value: "compact", label: "Compact" }]} /></div>
            <div className="table-style-row"><span>{columns}</span>
              <SegmentedControl<TableAlign> label={columns} size="sm" value={align} onChange={to => onAction({ type: "align", to })}
                choices={[
                  { value: "left", label: <AlignIcon icon={<AlignLeft size={14} />} name="Left" /> },
                  { value: "center", label: <AlignIcon icon={<AlignCenter size={14} />} name="Center" /> },
                  { value: "right", label: <AlignIcon icon={<AlignRight size={14} />} name="Right" /> },
                ]} /></div>
          </div>
        </ClearPopover>
      </div>
    </>}
    <span className="item-rule" aria-hidden="true" />
  </>;
}

const Look = ({ look }: { look: TableLook }) =>
  <svg className="look-art" viewBox="0 0 40 26" width="40" height="26" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">{lookArt[look]}</svg>;

const AlignIcon = ({ icon, name }: { icon: ReactNode; name: string }) =>
  <span className="style-glyph" title={name}>{icon}<span className="iu-sr">{name}</span></span>;

// A bin says "delete" but not what. These show the row or column that goes.
const RemoveRow = () => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <rect x="2" y="7" width="12" height="10" rx="1.5" /><path d="m17.5 9.5 5 5M22.5 9.5l-5 5" /></svg>;
const RemoveColumn = () => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <rect x="7" y="2" width="10" height="12" rx="1.5" /><path d="m9.5 17.5 5 5M14.5 17.5l-5 5" /></svg>;
