import {
  BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, Check, ChevronsDownUp, ChevronsUpDown, Copy,
  PanelTop, PanelTopClose, Table2, Trash2,
} from "lucide-react";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "../components/instrument/button";
import type { BoardNode } from "./model";
import {
  cellName, columnName, formatTsv, maxCellLength, parseTsv, rangeOf, selectionText, spansCells, tableMetrics,
  type Cell, type Selection, type TableAction, type TableAlign,
} from "./table";
import { fitTable } from "./table-layout";
import { tableKey, tableSelection, useTableSelection } from "./table-view";
import { PanelFloat, ShowControls } from "./panel-float";
import "./table-panel.css";

const { column: columnWidth, row: rowHeight, gutter, heading } = tableMetrics;

type Props = {
  node: BoardNode;
  boardId: string;
  selected: boolean;
  /** The table has the keyboard. */
  active: boolean;
  readOnly: boolean;
  onActivate: () => void;
  /** Ends editing. `focus` returns the keyboard to the canvas. */
  onLeave: (focus: boolean) => void;
  /** Commit text that is still waiting. */
  onFlush: () => void;
  onDraft: (row: number, column: number, text: string) => void;
  onDiscard: () => void;
  onAction: (action: TableAction) => void;
  onHistory: (redo: boolean) => void;
  onSave: () => void;
  onError: (message: string) => void;
  /** Hide or show the editing controls. */
  onClean: () => void;
  /** Fold the Sheet to its title bar, or restore it. */
  onCollapse: () => void;
};

const shown = (text: string) => {
  const line = text.search(/[\r\n]/);
  return line < 0 ? text : text.slice(0, line) + " ↵";
};

type RowProps = {
  id: string; row: number; cells: string[]; header: boolean;
  /** The selected columns of this row, or -1. */
  left: number; right: number; activeColumn: number;
  /** Row numbers show in the Sheet. A clean Sheet leaves them out. */
  gutter: boolean;
};

// Rows that selection doesn't touch keep their props, so moving the caret redraws only a row or two.
const Row = memo(function Row({ id, row, cells, header, left, right, activeColumn, gutter: numbered }: RowProps) {
  const head = header && row === 0;
  const inRow = left >= 0;
  return <tr aria-rowindex={row + (numbered ? 2 : 1)}>
    {numbered && <th scope="row" role="rowheader" className="table-gutter" data-gutter={row} data-head={head || undefined} data-in-range={inRow || undefined}>{row + 1}</th>}
    {cells.map((text, column) => <td key={column} id={`${id}-${row}-${column}`} data-cell="" data-row={row} data-column={column}
      role={head ? "columnheader" : "gridcell"} aria-colindex={column + (numbered ? 2 : 1)} aria-selected={column >= left && column <= right}
      data-header={head || undefined} data-selected={column >= left && column <= right ? "" : undefined}
      data-active={column === activeColumn ? "" : undefined}>
      <div className="table-text">{shown(text)}</div>
    </td>)}
  </tr>;
});

type ViewRowProps = {
  id: string; row: number; lines: string[][]; header: boolean; height: number;
  left: number; right: number; activeColumn: number; align?: TableAlign[]; band: boolean;
};

// The Table view's row. Its text arrives already broken into lines, exactly as the exports draw it.
const ViewRow = memo(function ViewRow({ id, row, lines, header, height, left, right, activeColumn, align, band }: ViewRowProps) {
  const head = header && row === 0;
  return <tr aria-rowindex={row + 1} data-band={band || undefined} style={{ height }}>
    {lines.map((text, column) => <td key={column} id={`${id}-${row}-${column}`} data-cell="" data-row={row} data-column={column}
      role={head ? "columnheader" : "gridcell"} aria-colindex={column + 1} aria-selected={column >= left && column <= right}
      data-header={head || undefined} data-selected={column >= left && column <= right ? "" : undefined}
      data-active={column === activeColumn ? "" : undefined} style={{ height, textAlign: align?.[column] }}>
      <div className="table-text">{text.join("\n")}</div>
    </td>)}
  </tr>;
});

export function TablePanel({
  node, boardId, selected, active, readOnly, onActivate, onLeave, onFlush, onDraft, onDiscard, onAction, onHistory, onSave, onError,
  onClean, onCollapse,
}: Props) {
  const cells = node.cells!;
  const header = !!node.header;
  const tableView = node.view === "table", clean = !!node.clean, collapsed = node.collapsed !== undefined;
  // The Table view's size is the layout of its text. The Sheet is a fixed grid of 128 by 32.
  const layout = tableView ? fitTable({ cells, header, width: node.width, tableStyle: node.tableStyle }) : undefined;
  const numbered = !tableView && !clean;
  const gut = numbered ? gutter : 0, top = numbered ? heading : 0;
  const boxOf = (row: number, column: number) => layout
    ? { left: layout.lefts[column], top: layout.tops[row], width: layout.columns[column], height: layout.rows[row] }
    : { left: gut + column * columnWidth, top: top + row * rowHeight, width: columnWidth, height: rowHeight };
  const key = tableKey(boardId, node.id);
  const selection = useTableSelection(key, cells);
  const range = rangeOf(selection);
  const rows = cells.length, columns = cells[0].length;
  const uid = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLTableElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState<{ row: number; column: number; draft: string }>();
  const editor = useRef(editing);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const drag = useRef<"cell" | "column" | "row" | undefined>(undefined);
  const name = node.label || (tableView ? "Table" : "Sheet");

  const move = (next: Selection) => tableSelection.set(key, next);
  const setEdit = (value: typeof editing) => { editor.current = value; setEditing(value); };
  const say = (text: string) => setNotice(text);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2400);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  // Entering the table puts the keyboard on its cells, ready to type.
  useEffect(() => {
    if (active && !root.current!.contains(document.activeElement)) grid.current?.focus({ preventScroll: true });
  }, [active]);

  // Keep the active cell in view by scrolling only the table, never the board around it.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const { row, column } = selection.focus;
    const at = boxOf(row, column);
    // Only the Sheet pins its header under the column letters.
    const pinned = top + (header && numbered ? rowHeight : 0);
    if (at.left < box.scrollLeft + gut) box.scrollLeft = at.left - gut;
    else if (at.left + at.width > box.scrollLeft + box.clientWidth) box.scrollLeft = at.left + at.width - box.clientWidth;
    if (header && row === 0 && numbered) return;
    if (at.top < box.scrollTop + pinned) box.scrollTop = at.top - pinned;
    else if (at.top + at.height > box.scrollTop + box.clientHeight) box.scrollTop = at.top + at.height - box.clientHeight;
  }, [selection.focus.row, selection.focus.column, header, tableView, clean]);

  // The cell editor grows with its text.
  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.style.height = "0";
    const least = editing ? boxOf(editing.row, editing.column).height : rowHeight;
    area.style.height = `${Math.min(Math.max(area.scrollHeight, least), Math.max(least, rowHeight * 6))}px`;
  }, [editing?.draft, editing?.row, editing?.column]);

  // A table that lost the keyboard while a cell was open keeps what was typed.
  useEffect(() => () => { if (editor.current) onFlush(); }, []);

  function focusGrid() {
    grid.current?.focus({ preventScroll: true });
  }

  function startEdit(cell: Cell, draft = cells[cell.row][cell.column]) {
    if (readOnly) return;
    // Rendered and focused now, so the key that started the edit lands in the cell.
    flushSync(() => {
      setEdit({ ...cell, draft });
      move({ anchor: cell, focus: cell });
    });
    if (header && numbered && cell.row === 0 && scroller.current) scroller.current.scrollTop = 0;
    const area = field.current;
    if (area) {
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
    }
  }

  function finishEdit(commit: boolean, to?: Cell | "stay") {
    const edit = editor.current;
    if (!edit) return true;
    if (commit && edit.draft.length > maxCellLength) {
      onError(`A cell holds at most ${maxCellLength.toLocaleString()} characters. Shorten it, or press Esc to cancel.`);
      return false;
    }
    setEdit(undefined);
    if (commit) onFlush();
    else onDiscard();
    if (to && to !== "stay") move({ anchor: to, focus: to });
    if (to) focusGrid();
    return true;
  }

  function step(row: number, column: number, dr: number, dc: number): Cell | undefined {
    const next = { row: row + dr, column: column + dc };
    return next.row < 0 || next.row >= rows || next.column < 0 || next.column >= columns ? undefined : next;
  }

  /** Where Tab goes: along the row, then to the next one. Undefined past either end. */
  function tabTo(from: Cell, back: boolean): Cell | undefined {
    if (!back) return from.column + 1 < columns ? { row: from.row, column: from.column + 1 }
      : from.row + 1 < rows ? { row: from.row + 1, column: 0 } : undefined;
    return from.column > 0 ? { row: from.row, column: from.column - 1 }
      : from.row > 0 ? { row: from.row - 1, column: columns - 1 } : undefined;
  }

  function copyRange(text: string, count: string) {
    if (!navigator.clipboard) return onError("Couldn’t copy. Select the cells and copy from the keyboard.");
    void navigator.clipboard.writeText(text).then(() => { setCopied(true); say(count); },
      () => onError("Couldn’t copy. Select the cells and copy from the keyboard."));
  }

  function run(action: TableAction) {
    onAction(action);
  }

  function pasteText(text: string) {
    if (readOnly || !text) return;
    run({ type: "paste", values: parseTsv(text) });
  }

  function onKeyDown(event: KeyboardEvent) {
    // Nothing typed in a table reaches a board shortcut.
    event.stopPropagation();
    const native = event.nativeEvent;
    const mod = event.ctrlKey || event.metaKey;
    const edit = editor.current;
    if (native.isComposing || event.keyCode === 229) {
      // The first key of an input method opens the cell, so the composition has somewhere to go.
      if (!edit && !readOnly && event.target === grid.current) startEdit(selection.focus, "");
      return;
    }
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      onSave();
      return;
    }
    if (edit) {
      const at = { row: edit.row, column: edit.column };
      if (event.key === "Escape") {
        event.preventDefault();
        finishEdit(false, "stay");
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (event.altKey) {
          const area = field.current;
          if (area) {
            area.setRangeText("\n", area.selectionStart, area.selectionEnd, "end");
            changeDraft(area.value);
          }
        } else finishEdit(true, mod ? "stay" : step(at.row, at.column, event.shiftKey ? -1 : 1, 0) ?? "stay");
      } else if (event.key === "Tab") {
        const to = tabTo(at, event.shiftKey);
        // At either end, Tab goes on to the next control on the page.
        if (!finishEdit(true, to ?? "stay") || to) event.preventDefault();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onLeave(true);
      return;
    }
    if (event.target !== grid.current) return;
    const { focus, anchor } = selection;
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const key = event.key;
    if (mod && !event.altKey && key.toLowerCase() === "a") {
      event.preventDefault();
      move({ anchor: { row: 0, column: 0 }, focus: { row: rows - 1, column: columns - 1 } });
    } else if (mod && !event.altKey && ["z", "y"].includes(key.toLowerCase())) {
      event.preventDefault();
      if (!readOnly) onHistory(key.toLowerCase() === "y" || event.shiftKey);
    } else if (event.altKey && event.shiftKey && arrows[key]) {
      event.preventDefault();
      if (!readOnly) run(key === "ArrowUp" ? { type: "insertRow", where: "above" } : key === "ArrowDown" ? { type: "insertRow", where: "below" }
        : { type: "insertColumn", where: key === "ArrowLeft" ? "left" : "right" });
    } else if (event.altKey && event.shiftKey && (key === "Backspace" || key === "Delete")) {
      event.preventDefault();
      if (!readOnly) run({ type: mod ? "deleteColumns" : "deleteRows" });
    } else if (arrows[key] && !event.altKey) {
      event.preventDefault();
      const [dr, dc] = arrows[key];
      const to = mod ? { row: dr ? (dr < 0 ? 0 : rows - 1) : focus.row, column: dc ? (dc < 0 ? 0 : columns - 1) : focus.column }
        : step(focus.row, focus.column, dr, dc) ?? focus;
      move({ anchor: event.shiftKey ? anchor : to, focus: to });
    } else if (key === "Tab" && !mod && !event.altKey) {
      const to = tabTo(focus, event.shiftKey);
      if (to) {
        event.preventDefault();
        move({ anchor: to, focus: to });
      }
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      const to = { row: mod ? (key === "Home" ? 0 : rows - 1) : focus.row, column: key === "Home" ? 0 : columns - 1 };
      move({ anchor: event.shiftKey ? anchor : to, focus: to });
    } else if (key === "PageUp" || key === "PageDown") {
      event.preventDefault();
      const page = Math.max(1, Math.floor(((scroller.current?.clientHeight ?? 200) - top) / rowHeight) - 1);
      const to = { row: Math.max(0, Math.min(rows - 1, focus.row + (key === "PageUp" ? -page : page))), column: focus.column };
      move({ anchor: event.shiftKey ? anchor : to, focus: to });
    } else if (key === " " && (event.ctrlKey || event.shiftKey)) {
      event.preventDefault();
      move(event.ctrlKey ? { anchor: { row: 0, column: focus.column }, focus: { row: rows - 1, column: focus.column } }
        : { anchor: { row: focus.row, column: 0 }, focus: { row: focus.row, column: columns - 1 } });
    } else if (key === "Enter" || key === "F2") {
      event.preventDefault();
      startEdit(focus);
    } else if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      if (!readOnly) run({ type: "clear" });
    } else if (!mod && !readOnly && (key.length === 1 || key === "Dead" || key === "Process") &&
        (!event.altKey || event.getModifierState("AltGraph") || key.length === 1)) {
      // The key itself is not cancelled: it types into the cell that opens under it.
      startEdit(focus, "");
    }
  }

  function changeDraft(draft: string) {
    const edit = editor.current;
    if (!edit) return;
    setEdit({ ...edit, draft });
    if (draft.length <= maxCellLength) onDraft(edit.row, edit.column, draft);
  }

  function pickColumn(index: number, extend: boolean): Selection {
    return { anchor: extend ? { row: 0, column: selection.anchor.column } : { row: 0, column: index }, focus: { row: rows - 1, column: index } };
  }
  function pickRow(index: number, extend: boolean): Selection {
    return { anchor: extend ? { row: selection.anchor.row, column: 0 } : { row: index, column: 0 }, focus: { row: index, column: columns - 1 } };
  }

  function onPointerDown(event: PointerEvent) {
    const target = event.target as Element;
    if (target.closest("textarea")) {
      event.stopPropagation();
      return;
    }
    const cell = target.closest<HTMLElement>("[data-cell]");
    const column = target.closest<HTMLElement>("[data-heading]");
    const row = target.closest<HTMLElement>("[data-gutter]");
    if (!cell && !column && !row) return;
    const at = cell && { row: Number(cell.dataset.row), column: Number(cell.dataset.column) };
    if (event.button === 2) {
      // The context menu acts on what was pressed.
      if (at && !(at.row >= range.top && at.row <= range.bottom && at.column >= range.left && at.column <= range.right)) move({ anchor: at, focus: at });
      return;
    }
    // Until the table is picked, a press picks it and moves it like any other panel.
    if (event.button !== 0 || !(readOnly || selected || active)) return;
    event.stopPropagation();
    if (editor.current) finishEdit(true);
    if (at) {
      drag.current = "cell";
      move({ anchor: event.shiftKey ? selection.anchor : at, focus: at });
    } else if (column) {
      drag.current = "column";
      move(column.dataset.heading === "all" ? { anchor: { row: 0, column: 0 }, focus: { row: rows - 1, column: columns - 1 } }
        : pickColumn(Number(column.dataset.heading), event.shiftKey));
    } else if (row) {
      drag.current = "row";
      move(pickRow(Number(row.dataset.gutter), event.shiftKey));
    }
    event.preventDefault();
    focusGrid();
    if (!active) onActivate();
    const mode = drag.current;
    const onMove = (e: globalThis.PointerEvent) => {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-cell], [data-heading], [data-gutter]");
      if (!over || !grid.current?.contains(over)) return;
      const current = tableSelection.get(key);
      const r = over.dataset.row !== undefined ? Number(over.dataset.row) : over.dataset.gutter !== undefined ? Number(over.dataset.gutter) : undefined;
      const c = over.dataset.column !== undefined ? Number(over.dataset.column)
        : over.dataset.heading && over.dataset.heading !== "all" ? Number(over.dataset.heading) : undefined;
      if (mode === "cell" && r !== undefined && c !== undefined) move({ anchor: current.anchor, focus: { row: r, column: c } });
      else if (mode === "column" && c !== undefined) move({ anchor: current.anchor, focus: { row: rows - 1, column: c } });
      else if (mode === "row" && r !== undefined) move({ anchor: current.anchor, focus: { row: r, column: columns - 1 } });
    };
    const done = () => {
      drag.current = undefined;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  }

  function onDoubleClick(event: React.MouseEvent) {
    const target = event.target as Element;
    const cell = target.closest<HTMLElement>("[data-cell]");
    if (target.closest("textarea") || cell) event.stopPropagation();
    if (cell && !target.closest("textarea")) startEdit({ row: Number(cell.dataset.row), column: Number(cell.dataset.column) });
  }

  function copyEvent(event: React.ClipboardEvent, cut: boolean) {
    // Inside a cell, the browser copies the text selected there.
    if (editor.current || event.target !== grid.current) return;
    event.preventDefault();
    event.stopPropagation();
    const count = (range.bottom - range.top + 1) * (range.right - range.left + 1);
    event.clipboardData.setData("text/plain", selectionText(cells, selection));
    say(`${cut ? "Cut" : "Copied"} ${count} ${count === 1 ? "cell" : "cells"}`);
    if (cut && !readOnly) run({ type: "clear" });
  }

  function pasteEvent(event: React.ClipboardEvent) {
    const text = event.clipboardData.getData("text/plain");
    if (editor.current) {
      // One value pastes into the cell being typed in. Several cells paste as cells, from this one.
      if (!spansCells(text)) {
        event.stopPropagation();
        return;
      }
      setEdit(undefined);
      onDiscard();
    } else if (event.target !== grid.current) return;
    event.preventDefault();
    event.stopPropagation();
    pasteText(text);
  }

  function copyAll() {
    copyRange(formatTsv(cells), `Copied ${rows} × ${columns} table`);
  }

  // A press on a header control must neither move the panel nor take the caret from the cells.
  const control = {
    onPointerDown: (event: PointerEvent) => { event.stopPropagation(); if (active) event.preventDefault(); },
    onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
  };
  const act = (action: TableAction) => (event: React.MouseEvent) => {
    run(action);
    if (event.detail) { focusGrid(); if (!active) onActivate(); }
  };
  const total = columns * columnWidth + gut;
  const activeId = `${uid}-${selection.focus.row}-${selection.focus.column}`;
  const rowRange = (r: number) => r >= range.top && r <= range.bottom;
  const keyboardOnly = (event: React.MouseEvent) => event.detail === 0;
  const look = node.tableStyle?.look ?? "grid", compact = node.tableStyle?.density === "compact";

  // Hiding or showing controls takes the button that was pressed with it. A keyboard user lands on its opposite number.
  function toggleClean(event: React.MouseEvent) {
    const keyboard = keyboardOnly(event), becoming = !clean;
    onClean();
    if (keyboard) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(becoming ? ".panel-show" : "[data-hide-controls]")?.focus());
    else if (active) focusGrid();
  }

  const rowTools = !readOnly && <>
    <div className="table-group" role="group" aria-label="Row">
      <span className="table-group-label" aria-hidden="true">Row</span>
      <Button variant="ghost" iconOnly icon={<BetweenHorizontalStart />} title="Insert row above (Alt+Shift+↑)" aria-label="Insert row above"
        {...control} onClick={act({ type: "insertRow", where: "above" })} />
      <Button variant="ghost" iconOnly icon={<BetweenHorizontalEnd />} title="Insert row below (Alt+Shift+↓)" aria-label="Insert row below"
        {...control} onClick={act({ type: "insertRow", where: "below" })} />
      <Button variant="ghost" iconOnly icon={<Trash2 />} title="Delete row (Alt+Shift+Backspace)" aria-label="Delete row"
        {...control} onClick={act({ type: "deleteRows" })} />
    </div>
    <div className="table-group" role="group" aria-label="Column">
      <span className="table-group-label" aria-hidden="true">Col</span>
      <Button variant="ghost" iconOnly icon={<BetweenVerticalStart />} title="Insert column left (Alt+Shift+←)" aria-label="Insert column left"
        {...control} onClick={act({ type: "insertColumn", where: "left" })} />
      <Button variant="ghost" iconOnly icon={<BetweenVerticalEnd />} title="Insert column right (Alt+Shift+→)" aria-label="Insert column right"
        {...control} onClick={act({ type: "insertColumn", where: "right" })} />
      <Button variant="ghost" iconOnly icon={<Trash2 />} title="Delete column (Ctrl+Alt+Shift+Backspace)" aria-label="Delete column"
        {...control} onClick={act({ type: "deleteColumns" })} />
    </div>
    <Button variant="ghost" iconOnly icon={<PanelTop />} pressed={header} title="Header row" aria-label="Header row"
      {...control} onClick={act({ type: "header", on: !header })} />
  </>;
  const copyButton = <Button variant="ghost" iconOnly icon={copied ? <Check /> : <Copy />} title="Copy table as spreadsheet text"
    aria-label={copied ? "Table copied" : "Copy table"} {...control} onClick={event => { copyAll(); if (event.detail) focusGrid(); }} />;
  const hideButton = !readOnly && <Button variant="ghost" iconOnly icon={<PanelTopClose />} title="Hide controls" aria-label="Hide controls"
    data-hide-controls="" {...control} onClick={toggleClean} />;

  const rowList = layout
    ? cells.map((_, r) => <ViewRow key={r} id={uid} row={r} lines={layout.lines[r]} header={header} height={layout.rows[r]}
      left={rowRange(r) ? range.left : -1} right={rowRange(r) ? range.right : -1}
      activeColumn={r === selection.focus.row ? selection.focus.column : -1} align={node.tableStyle?.align}
      band={r > (header ? 0 : -1) && (r - (header ? 1 : 0)) % 2 === 1} />)
    : cells.map((line, r) => <Row key={r} id={uid} row={r} cells={line} header={header} gutter={numbered}
      left={rowRange(r) ? range.left : -1} right={rowRange(r) ? range.right : -1}
      activeColumn={r === selection.focus.row ? selection.focus.column : -1} />);
  const editorBox = editing && boxOf(editing.row, editing.column);

  return <div ref={root} className="table-panel" data-view={tableView ? "table" : "sheet"} data-clean={clean || undefined}
    data-collapsed={collapsed || undefined} data-selected={selected || undefined} data-editing={active || undefined} tabIndex={-1}
    onKeyDown={onKeyDown} onCopy={event => copyEvent(event, false)} onCut={event => copyEvent(event, true)} onPaste={pasteEvent}
    onBlur={event => {
      const panel = event.currentTarget;
      if (panel.contains(event.relatedTarget)) return;
      if (editor.current && !finishEdit(true)) { setEdit(undefined); onDiscard(); }
      onFlush();
      // Switching windows blurs without moving focus. Stay in the table for the way back.
      setTimeout(() => { if (!panel.contains(document.activeElement)) onLeave(false); });
    }}>
    <div className="table-card" data-look={tableView ? look : undefined} data-density={tableView && compact ? "compact" : undefined}
      style={layout ? { "--pad-x": `${layout.padX}px`, "--pad-y": `${layout.padY}px` } as React.CSSProperties : undefined}>
      {numbered || collapsed ? <div className="table-head">
        <Table2 aria-hidden="true" />
        <span className="table-title">{name}</span>
        {!collapsed && rowTools}
        {!collapsed && copyButton}
        {!collapsed && hideButton}
        {!readOnly && <Button variant="ghost" iconOnly icon={collapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
          title={collapsed ? "Expand" : "Collapse to title bar"} aria-label={collapsed ? "Expand" : "Collapse"} aria-expanded={!collapsed}
          {...control} onClick={event => { onCollapse(); if (!keyboardOnly(event)) onLeave(true); }} />}
      </div> : null}
      {!collapsed && <>
        <div ref={scroller} className="table-scroll" data-table-scroll={active ? "editing" : selected ? "selected" : undefined}>
          <div className="table-sheet" style={{ width: layout ? layout.width - 2 : total, height: layout ? layout.height - 2 : top + rows * rowHeight }}
            onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
            <table ref={grid} role="grid" tabIndex={0} aria-label={`${name}. ${rows} rows, ${columns} columns. ${readOnly ? "Read only." : "Enter edits, Escape leaves."}`}
              aria-rowcount={rows + (numbered ? 1 : 0)} aria-colcount={columns + (numbered ? 1 : 0)} aria-activedescendant={activeId} aria-multiselectable="true"
              aria-readonly={readOnly || undefined} data-header={header || undefined}
              onFocus={() => { if (!active) onActivate(); }}
              style={{ width: layout ? layout.width - 2 : total, ["--sheet-head" as string]: `${top}px` }}>
              <colgroup>{numbered && <col style={{ width: gutter }} />}{cells[0].map((_, c) =>
                <col key={c} style={{ width: layout ? layout.columns[c] : columnWidth }} />)}</colgroup>
              {numbered && <thead><tr aria-rowindex={1}>
                <th className="table-corner" data-heading="all" aria-label="Select all cells" />
                {cells[0].map((_, c) => <th key={c} scope="col" className="table-heading" data-heading={c} aria-colindex={c + 2}
                  data-in-range={c >= range.left && c <= range.right || undefined}>{columnName(c)}</th>)}
              </tr></thead>}
              <tbody>{rowList}</tbody>
            </table>
            {editing && editorBox && <textarea ref={field} className="table-editor" aria-label={`Cell ${cellName(editing)}`} value={editing.draft} rows={1}
              spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-invalid={editing.draft.length > maxCellLength || undefined}
              data-header={header && editing.row === 0 || undefined}
              style={{ left: editorBox.left, top: editorBox.top, width: editorBox.width, textAlign: node.tableStyle?.align?.[editing.column],
                ...(layout && { padding: `${layout.padY - 2}px ${layout.padX - 2}px` }) }}
              onChange={event => changeDraft(event.target.value)} />}
          </div>
        </div>
        {numbered ? <div className="table-foot">
          <span className="table-ref" aria-hidden="true">{cellName(selection.focus)}</span>
          <span className="table-size" aria-hidden="true">{rows} × {columns}</span>
          <span className="table-hint" role="status">{notice || (readOnly ? "View only" : editing ? <><kbd>Enter</kbd> save · <kbd>Esc</kbd> cancel</>
            : active ? <><kbd>Enter</kbd> edit · <kbd>Esc</kbd> leave table</> : <><kbd>Enter</kbd> to edit</>)}</span>
        </div> : <span className="table-live" role="status">{notice}</span>}
      </>}
    </div>
    {!readOnly && !collapsed && (clean
      ? <ShowControls name={name} onShow={toggleClean} />
      : tableView && <PanelFloat label={`${name} controls`}>
        {rowTools}
        {copyButton}
        {hideButton}
      </PanelFloat>)}
  </div>;
}
