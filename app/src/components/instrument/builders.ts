import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { Column } from "./table";
import { formatReadingParts } from "./format";

export * from "./format";

export interface FieldColumn<T> {
  field: keyof T & string;
  label: string;
  numeric?: boolean;
  mono?: boolean;
  unit?: string;
  width?: string;
  sortable?: boolean;
  digits?: number;
  format?: (value: T[keyof T], row: T) => string;
}

export function buildColumns<T>(fields: readonly FieldColumn<T>[]): Column<T>[] {
  return fields.map(({ field, label, numeric, mono, unit, width, sortable, digits, format }) => ({
    key: field, label, numeric, mono, unit, width, sortable,
    sortValue: sortable ? (row: T) => {
      const value = row[field];
      return typeof value === "string" || typeof value === "number" ? value : null;
    } : undefined,
    cell(row) {
      const value = row[field];
      if (format) return format(value, row);
      if (digits !== undefined && typeof value === "number") return formatReadingParts(value, "", digits).value;
      return String(value ?? "—");
    },
  }));
}

export interface FilterRule<T> { field: keyof T; operator: "contains" | "equals" | "gte" | "lte"; value: string | number }
export function buildFilter<T>(rules: readonly FilterRule<T>[]): (row: T) => boolean {
  return row => rules.every(rule => {
    const cell = row[rule.field];
    if (cell === null || cell === undefined) return false;
    if (rule.operator === "contains") return String(cell).toLowerCase().includes(String(rule.value).toLowerCase());
    if (rule.operator === "equals") return String(cell) === String(rule.value);
    if (String(cell).trim() === "" || String(rule.value).trim() === "") return false;
    const actual = Number(cell), expected = Number(rule.value);
    return Number.isFinite(actual) && Number.isFinite(expected) && (rule.operator === "gte" ? actual>=expected : actual<=expected);
  });
}

export interface PanelDefinition { id:string; title:string; component:string; relativeTo?:string; direction?:"left"|"right"|"above"|"below"|"within"; params?: { designator?: string; closable?: boolean } }
export function buildDockLayout(definitions: readonly PanelDefinition[]) {
  const ids = new Set<string>();
  for (const def of definitions) {
    if (!def.id || ids.has(def.id)) throw new Error("Dock panel IDs must be non-empty and unique");
    if (def.relativeTo && !ids.has(def.relativeTo)) throw new Error("Place the referenced panel earlier in the layout");
    ids.add(def.id);
  }
  return (api:DockviewApi) => {
    const panels = new Map<string,IDockviewPanel>();
    for (const def of definitions) {
      const referencePanel = def.relativeTo ? panels.get(def.relativeTo) : undefined;
      const panel = api.addPanel({id:def.id,title:def.title,component:def.component,params:def.params,position:referencePanel ? { referencePanel,direction:def.direction ?? "within" } : undefined});
      panels.set(def.id,panel);
    }
  };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds<0) return "—";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole/3600), m = Math.floor(whole/60)%60, s = whole%60;
  return (h ? h+":"+String(m).padStart(2,"0") : String(m)) + ":" + String(s).padStart(2,"0");
}
