// Table rules shared by the app and the Worker. Cells are inert plain text: never evaluated,
// rendered as markup or fetched. Nothing here touches the DOM.
import { maxCloudBoardBytes, utf8Bytes } from "./code.ts";

export const maxTableRows = 200;
export const maxTableColumns = 40;
export const maxCellLength = 4096;
/** Counted as the JSON-encoded bytes of the cells. */
export const maxTableBytes = 256 * 1024;
export const maxBoardTableBytes = 512 * 1024;

/** Pixel geometry of the panel and of the picture drawn for exports. Columns and rows are uniform. */
export const tableMetrics = { column: 128, row: 32, gutter: 40, heading: 24, head: 34, foot: 24 } as const;
export const tableSize = { width: 480, height: 240, minWidth: 320, minHeight: 168 } as const;

// ---- Presentation of the Table view. Stored on the node and shared by every output. ----

export const tableLooks = ["grid", "rows", "minimal", "banded"] as const;
export const tableAligns = ["left", "center", "right"] as const;
export type TableLook = typeof tableLooks[number];
export type TableAlign = typeof tableAligns[number];
/** Absent fields mean Grid, comfortable and left aligned. `align` has one entry per column. */
export interface TableStyle { look?: TableLook; density?: "compact"; align?: TableAlign[] }

export type Cells = string[][];
export interface Cell { row: number; column: number }
/** The anchor stays where the selection began; the focus is the active cell. */
export interface Selection { anchor: Cell; focus: Cell }
export interface Range { top: number; left: number; bottom: number; right: number }

export const tableLimitMessage =
  "That would pass the table size limit (200 rows, 40 columns, 4,096 characters per cell, 256 KiB per table, 512 KiB of tables per board, within a 1 MiB cloud board). Nothing was changed.";

export const blankCells = (rows = 3, columns = 3): Cells => Array.from({ length: rows }, () => Array<string>(columns).fill(""));

export const cellBytes = (cells: Cells) => utf8Bytes(JSON.stringify(cells));

/** The control characters that cannot survive in a saved cell; tabs and line breaks are fine. */
const unsafeText = /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u;

export function checkCells(value: unknown, at: string): Cells {
  if (!Array.isArray(value) || !value.length || value.length > maxTableRows) {
    throw new Error(`${at} needs 1 to ${maxTableRows} rows`);
  }
  const columns = Array.isArray(value[0]) ? value[0].length : 0;
  if (!columns || columns > maxTableColumns) throw new Error(`${at} needs 1 to ${maxTableColumns} columns`);
  const cells = value.map((row, r) => {
    if (!Array.isArray(row) || row.length !== columns) throw new Error(`${at}[${r}] must have ${columns} cells like the first row`);
    return row.map((cell, c) => {
      if (typeof cell !== "string") throw new Error(`${at}[${r}][${c}] must be text`);
      if (cell.length > maxCellLength) throw new Error(`${at}[${r}][${c}] is over ${maxCellLength} characters`);
      if (unsafeText.test(cell)) throw new Error(`${at}[${r}][${c}] has characters that cannot be stored`);
      return cell;
    });
  });
  if (cellBytes(cells) > maxTableBytes) throw new Error(`${at} is over the 256 KiB table limit`);
  return cells;
}

type TableItem = { id: string; cells?: Cells };

/** Whether `cells` fits for table `id`, alone, with the board's other tables, and in a hosted board. */
export function tableFits(board: { nodes: TableItem[] }, id: string, cells: Cells, cloud: boolean) {
  if (cells.length > maxTableRows || !cells.length || cells[0].length > maxTableColumns) return false;
  if (cells.some(row => row.some(cell => cell.length > maxCellLength))) return false;
  const own = cellBytes(cells);
  let others = 0, previous = 0;
  for (const node of board.nodes) {
    if (!node.cells) continue;
    if (node.id === id) previous = cellBytes(node.cells);
    else others += cellBytes(node.cells);
  }
  if (own > maxTableBytes || others + own > maxBoardTableBytes) return false;
  return !cloud || utf8Bytes(JSON.stringify(board)) - previous + own <= maxCloudBoardBytes;
}

export const rangeOf = ({ anchor, focus }: Selection): Range => ({
  top: Math.min(anchor.row, focus.row), bottom: Math.max(anchor.row, focus.row),
  left: Math.min(anchor.column, focus.column), right: Math.max(anchor.column, focus.column),
});

export const clampCell = (cells: Cells, { row, column }: Cell): Cell => ({
  row: Math.max(0, Math.min(cells.length - 1, row)), column: Math.max(0, Math.min(cells[0].length - 1, column)),
});

export function clampSelection(cells: Cells, { anchor, focus }: Selection): Selection {
  return { anchor: clampCell(cells, anchor), focus: clampCell(cells, focus) };
}

/** Spreadsheet column names: A, B … Z, AA, AB … */
export function columnName(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}

export const cellName = ({ row, column }: Cell) => columnName(column) + (row + 1);

// ---- Tab separated values, as spreadsheets copy and paste them ----

/**
 * Parse spreadsheet text. Fields split at tabs and rows at line breaks, except inside a field
 * that opens with a double quote, where tabs, line breaks and "" belong to the text.
 * One trailing line break (which spreadsheets add) does not make another row. Short rows are
 * padded so the result is rectangular. Nothing is evaluated or interpreted as markup.
 */
export function parseTsv(text: string): Cells {
  const rows: string[][] = [];
  let row: string[] = [], field = "", i = 0;
  const end = () => { row.push(field); field = ""; };
  while (i < text.length) {
    const char = text[i];
    if (char === '"' && !field) {
      let quoted = "", closed = false;
      for (i++; i < text.length; i++) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') { quoted += '"'; i++; } else { closed = true; i++; break; }
        } else quoted += text[i];
      }
      // A quote that never closes, or is followed by more text, is plain text rather than lost data.
      const next = text[i];
      if (closed && (next === undefined || next === "\t" || next === "\n" || next === "\r")) field = quoted;
      else { field = '"' + quoted + (closed ? '"' : ""); }
      continue;
    }
    if (char === "\t") { end(); i++; }
    else if (char === "\n" || char === "\r") {
      end();
      rows.push(row);
      row = [];
      i += char === "\r" && text[i + 1] === "\n" ? 2 : 1;
      if (i >= text.length) return rectangle(rows);
    } else { field += char; i++; }
  }
  end();
  rows.push(row);
  return rectangle(rows);
}

function rectangle(rows: string[][]): Cells {
  const width = Math.max(1, ...rows.map(row => row.length));
  return rows.map(row => row.concat(Array<string>(width - row.length).fill("")));
}

const needsQuotes = /["\t\r\n]/;

export function formatTsv(cells: Cells, range?: Range) {
  const { top, bottom, left, right } = range ?? { top: 0, left: 0, bottom: cells.length - 1, right: cells[0].length - 1 };
  return cells.slice(top, bottom + 1).map(row => row.slice(left, right + 1)
    .map(cell => needsQuotes.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join("\t")).join("\n");
}

/** Clipboard text that is more than a single plain value, so it spans cells. */
export const spansCells = (text: string) => /[\t\r\n]/.test(text.replace(/(\r\n|\r|\n)$/, ""));

// ---- Edits. Each returns the whole next table, or a reason it refused. ----

export type TableAction =
  | { type: "insertRow"; where: "above" | "below" }
  | { type: "insertColumn"; where: "left" | "right" }
  | { type: "deleteRows" }
  | { type: "deleteColumns" }
  | { type: "clear" }
  | { type: "paste"; values: Cells }
  | { type: "header"; on: boolean }
  | { type: "align"; to: TableAlign };

export interface TableState { cells: Cells; header: boolean; selection: Selection; align?: TableAlign[] }
export type TableResult = (TableState & { changed: boolean }) | { refuse: string };

const single = (cell: Cell): Selection => ({ anchor: cell, focus: cell });

export function applyTableAction(state: TableState, action: TableAction): TableResult {
  const { cells, header, selection } = state;
  const range = rangeOf(selection), { row, column } = selection.focus;
  const next = (changes: Partial<TableState>) => ({ ...state, ...changes, changed: true });
  switch (action.type) {
    case "insertRow": {
      if (cells.length >= maxTableRows) return { refuse: `A table holds at most ${maxTableRows} rows.` };
      const at = action.where === "above" ? range.top : range.bottom + 1;
      const rows = [...cells.slice(0, at), Array<string>(cells[0].length).fill(""), ...cells.slice(at)];
      return next({ cells: rows, selection: single({ row: at, column }) });
    }
    case "insertColumn": {
      if (cells[0].length >= maxTableColumns) return { refuse: `A table holds at most ${maxTableColumns} columns.` };
      const at = action.where === "left" ? range.left : range.right + 1;
      return next({ cells: cells.map(line => [...line.slice(0, at), "", ...line.slice(at)]), selection: single({ row, column: at }),
        align: state.align && [...state.align.slice(0, at), "left", ...state.align.slice(at)] });
    }
    case "deleteRows": {
      if (range.bottom - range.top + 1 >= cells.length) return { refuse: "A table keeps at least one row. Clear the cells instead." };
      const rows = [...cells.slice(0, range.top), ...cells.slice(range.bottom + 1)];
      return next({ cells: rows, selection: single(clampCell(rows, { row: range.top, column })) });
    }
    case "deleteColumns": {
      if (range.right - range.left + 1 >= cells[0].length) return { refuse: "A table keeps at least one column. Clear the cells instead." };
      const rows = cells.map(line => [...line.slice(0, range.left), ...line.slice(range.right + 1)]);
      return next({ cells: rows, selection: single(clampCell(rows, { row, column: range.left })),
        align: state.align && [...state.align.slice(0, range.left), ...state.align.slice(range.right + 1)] });
    }
    case "clear": {
      let changed = false;
      const rows = cells.map((line, r) => line.map((cell, c) => {
        if (r < range.top || r > range.bottom || c < range.left || c > range.right || !cell) return cell;
        changed = true;
        return "";
      }));
      return changed ? next({ cells: rows }) : { ...state, changed: false };
    }
    case "paste": {
      // From the active cell. A single value fills the whole selection, as spreadsheets do.
      const { values } = action;
      const fill = values.length === 1 && values[0].length === 1 && (range.bottom > range.top || range.right > range.left);
      const top = fill ? range.top : row, left = fill ? range.left : column;
      const height = fill ? range.bottom - range.top + 1 : values.length;
      const width = fill ? range.right - range.left + 1 : values[0].length;
      const rowsNeeded = Math.max(cells.length, top + height), columnsNeeded = Math.max(cells[0].length, left + width);
      if (rowsNeeded > maxTableRows || columnsNeeded > maxTableColumns) {
        return { refuse: `That paste needs ${rowsNeeded} rows and ${columnsNeeded} columns. A table holds ${maxTableRows} by ${maxTableColumns}. Nothing was pasted.` };
      }
      for (const line of values) for (const value of line) {
        if (value.length > maxCellLength) return { refuse: `A pasted cell is over ${maxCellLength} characters. Nothing was pasted.` };
        if (unsafeText.test(value)) return { refuse: "The pasted text has control characters that cannot be stored. Nothing was pasted." };
      }
      const rows = Array.from({ length: rowsNeeded }, (_, r) => Array.from({ length: columnsNeeded }, (_, c) => {
        if (r >= top && r < top + height && c >= left && c < left + width) {
          return fill ? values[0][0] : values[r - top][c - left];
        }
        return cells[r]?.[c] ?? "";
      }));
      const focus = { row: top + height - 1, column: left + width - 1 };
      return next({ cells: rows, selection: { anchor: { row: top, column: left }, focus },
        align: state.align && [...state.align, ...Array<TableAlign>(Math.max(0, columnsNeeded - state.align.length)).fill("left")] });
    }
    case "header":
      return header === action.on ? { ...state, changed: false } : next({ header: action.on });
    case "align": {
      const align = Array.from({ length: cells[0].length }, (_, c) => state.align?.[c] ?? "left");
      for (let c = range.left; c <= range.right; c++) align[c] = action.to;
      return align.every((value, c) => value === (state.align?.[c] ?? "left")) ? { ...state, changed: false } : next({ align });
    }
  }
}

/** The text of the cells a keyboard or clipboard command acts on. */
export const selectionText = (cells: Cells, selection: Selection) => formatTsv(cells, rangeOf(selection));

/** Edit one cell, leaving every other cell alone. Undefined when the cell no longer exists. */
export function withCell(cells: Cells, { row, column }: Cell, text: string): Cells | undefined {
  if (row < 0 || row >= cells.length || column < 0 || column >= cells[0].length) return undefined;
  return cells.map((line, r) => r === row ? line.map((cell, c) => c === column ? text : cell) : line);
}

// ---- Markdown ----

const markdownCell = (cell: string) => cell.replace(/\r\n|\r|\n/g, "\u0000")
  .replace(/[\\`*_{}\[\]()<>!&~|#]/g, "\\$&").replaceAll("\u0000", "<br>").replace(/\t/g, " ").trim();

/** A pipe table. Without a header row the first line is empty, because the format requires one. */
export function tableMarkdown(cells: Cells, header: boolean) {
  const line = (row: string[]) => `| ${row.map(markdownCell).join(" | ")} |`;
  const head = header ? cells[0] : Array<string>(cells[0].length).fill("");
  return [line(head), `| ${head.map(() => "---").join(" | ")} |`, ...cells.slice(header ? 1 : 0).map(line)].join("\n") + "\n";
}
