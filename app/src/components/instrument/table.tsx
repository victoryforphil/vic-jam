"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { EmptyState } from "./empty-state";
import type { SortDirection, SortState } from "./format";

export type Density = "compact" | "default" | "comfortable";

export interface Column<T> {
  key: string;
  label: string;
  cell: (row: T) => ReactNode;
  numeric?: boolean;
  mono?: boolean;
  unit?: string;
  width?: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  tone?: (row: T) => "caution" | "warning" | undefined;
  className?: string;
}

export interface DataTableProps<T> {
  label: string;
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  loading?: boolean;
  loadingRows?: number;
  error?: ReactNode;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  selectedKey?: string | null;
  onRowSelect?: (key: string, row: T) => void;
  rowTone?: (row: T) => "warning" | undefined;
  density?: Density;
  stickyHeader?: boolean;
  hideHeader?: boolean;
  className?: string;
  style?: CSSProperties;
}

const skeletonWidths = ["72%", "48%", "60%", "36%", "40%"];

function SortIcon({ direction }: { direction?: SortDirection }) {
  return <svg className="iu-table-sort-icon" width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
    {direction === "ascending" ? <path d="M0 6 4 2l4 4Z" />
      : direction === "descending" ? <path d="M0 2h8L4 6Z" />
      : <path d="M1 3 4 0l3 3ZM1 5h6L4 8Z" />}
  </svg>;
}

function TableHeader<T>({ column, sort, onSortChange }: { column: Column<T>; sort?: SortState | null; onSortChange?: (sort: SortState) => void }) {
  const direction = column.sortable && sort?.key === column.key ? sort.direction : undefined;
  const sortable = column.sortable && onSortChange != null;
  const heading = <>
    <span className="iu-table-head-label" title={column.label}>{column.label}</span>
    {column.unit && <>{" "}<span className="iu-table-unit">{column.unit}</span></>}
    {(sortable || direction) && <SortIcon direction={direction} />}
  </>;
  return <th className={column.numeric ? "iu-table-head iu-num" : "iu-table-head"} scope="col" data-sortable={sortable || undefined}
    data-align={column.numeric ? "end" : undefined} aria-sort={direction}>
    {sortable ? <button type="button" className="iu-table-sort" onClick={() =>
      onSortChange({ key: column.key, direction: direction === "ascending" ? "descending" : "ascending" })}>
      {heading}
    </button> : <span className="iu-table-head-content">{heading}</span>}
  </th>;
}

export function DataTable<T>({
  label, rows, columns, rowKey, empty, loading = false, loadingRows = 3, error, sort, onSortChange,
  selectedKey, onRowSelect, rowTone, density, stickyHeader = true, hideHeader = false, className, style,
}: DataTableProps<T>) {
  const rowElements = useRef(new Map<string, HTMLTableRowElement>());
  const [activeKey, setActiveKey] = useState<string>();
  const items = rows.map(row => ({ row, key: rowKey(row) }));
  const hasActive = items.some(item => item.key === activeKey);
  const tabKey = hasActive ? activeKey : items.find(item => item.key === selectedKey)?.key ?? items[0]?.key;
  const columnCount = Math.max(1, columns.length);
  const hasError = error !== undefined && error !== null && error !== false;
  const skeletonCount = Number.isFinite(loadingRows) ? Math.max(0, Math.trunc(loadingRows)) : 3;

  useEffect(() => {
    if (activeKey !== undefined && !hasActive) setActiveKey(undefined);
  }, [activeKey, hasActive]);

  function focusRow(key: string) {
    setActiveKey(key);
    const element = rowElements.current.get(key);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function rowKeyDown(event: KeyboardEvent<HTMLTableRowElement>, index: number) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const item = items[index];
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = index + 1; break;
      case "ArrowUp": next = index - 1; break;
      case "Home": next = 0; break;
      case "End": next = items.length - 1; break;
      case "PageDown": next = index + 10; break;
      case "PageUp": next = index - 10; break;
      case "Enter":
      case " ":
        event.preventDefault();
        onRowSelect?.(item.key, item.row);
        return;
      default: return;
    }
    event.preventDefault();
    focusRow(items[Math.max(0, Math.min(items.length - 1, next))].key);
  }

  return <div className={className ? `iu-table-wrap ${className}` : "iu-table-wrap"} data-iu-density={density} style={style}>
    <table className="iu-table" aria-label={label} aria-busy={loading || undefined} data-sticky={stickyHeader ? undefined : "false"}>
      {columns.some(column => column.width) && <colgroup>
        {columns.map(column => <col key={column.key} style={column.width ? { width: column.width } : undefined} />)}
      </colgroup>}
      <thead className={hideHeader ? "iu-sr" : undefined}><tr>
        {columns.map(column => <TableHeader key={column.key} column={column} sort={sort} onSortChange={hideHeader ? undefined : onSortChange} />)}
      </tr></thead>
      <tbody>
        {hasError ? <tr><td className="iu-table-state" colSpan={columnCount}>{error}</td></tr>
          : items.length ? items.map(({ row, key }, index) => <tr key={key} className="iu-table-row"
            aria-current={selectedKey === key ? true : undefined} data-tone={rowTone?.(row)}
            data-selectable={onRowSelect ? true : undefined} tabIndex={onRowSelect ? (key === tabKey ? 0 : -1) : undefined}
            ref={onRowSelect ? element => {
              if (element) rowElements.current.set(key, element);
              else rowElements.current.delete(key);
            } : undefined}
            onFocus={onRowSelect ? event => { if (event.target === event.currentTarget) setActiveKey(key); } : undefined}
            onKeyDown={onRowSelect ? event => rowKeyDown(event, index) : undefined}
            onClick={onRowSelect ? event => {
              if (event.target instanceof Element && event.target.closest("a, button, input, select, textarea, [role='button'], [contenteditable='true']")) return;
              focusRow(key);
              onRowSelect(key, row);
            } : undefined}>
            {columns.map(column => <td key={column.key}
              className={["iu-table-cell", column.numeric ? "iu-num" : undefined, column.className].filter(Boolean).join(" ")}
              data-kind={column.numeric ? "numeric" : column.mono ? "mono" : "text"} data-tone={column.tone?.(row)}>
              {column.cell(row)}
            </td>)}
          </tr>)
          : loading ? Array.from({ length: skeletonCount }, (_, rowIndex) => <tr key={rowIndex} className="iu-table-row" data-state="loading">
            {Array.from({ length: columnCount }, (_, columnIndex) => <td key={columnIndex} className="iu-table-cell">
              {rowIndex === 0 && columnIndex === 0 && <span className="iu-sr">Loading {label}</span>}
              <span className="iu-table-skeleton" aria-hidden="true" style={{ width: skeletonWidths[(rowIndex + columnIndex) % skeletonWidths.length] }} />
            </td>)}
          </tr>)
          : <tr><td className="iu-table-state" colSpan={columnCount}>{empty ?? <EmptyState title="No records" />}</td></tr>}
      </tbody>
    </table>
  </div>;
}
