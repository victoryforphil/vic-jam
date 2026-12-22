export interface ReadingParts {
  value: string;
  unit: string;
  valid: boolean;
}

function fixedReading(value: number, digits: number) {
  const fixed = value.toFixed(Math.max(0, Math.min(12, Math.floor(digits))));
  return Number(fixed) === 0 ? fixed.replace(/^-/, "") : fixed;
}

export function formatReading(value: number | null | undefined, unit = "", digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return fixedReading(value, digits) + (unit ? " " + unit : "");
}

export function formatReadingParts(value: number | null | undefined, unit = "", digits = 1): ReadingParts {
  if (value == null || !Number.isFinite(value)) return { value: "– – –", unit, valid: false };
  return { value: fixedReading(value, digits).replace(/^-/, "−"), unit, valid: true };
}

export function formatAge(seconds: number): string {
  if (seconds < 0 || !Number.isFinite(seconds)) return "";
  if (seconds < 60) return Math.floor(seconds) + "s";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m";
  return Math.floor(seconds / 3600) + "h";
}

export type LimitLevel = "normal" | "caution" | "warning";

export interface ReadoutLimits {
  min: number;
  max: number;
  cautionLow?: number;
  cautionHigh?: number;
  warningLow?: number;
  warningHigh?: number;
}

export interface LimitZone {
  from: number;
  to: number;
  zone: LimitLevel;
}

export function limitLevel(value: number | null | undefined, limits?: ReadoutLimits): LimitLevel {
  if (value == null || !Number.isFinite(value) || !limits) return "normal";
  if (value <= (limits.warningLow ?? -Infinity) || value >= (limits.warningHigh ?? Infinity)) return "warning";
  if (value <= (limits.cautionLow ?? -Infinity) || value >= (limits.cautionHigh ?? Infinity)) return "caution";
  return "normal";
}

export function limitZones(limits: ReadoutLimits): LimitZone[] {
  const { min, max, warningLow, cautionLow, cautionHigh, warningHigh } = limits;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const bounds = [min, ...[warningLow, cautionLow, cautionHigh, warningHigh]
    .filter((bound): bound is number => bound !== undefined && bound > min && bound < max)
    .sort((a, b) => a - b), max];
  const zones: LimitZone[] = [];
  for (let index = 1; index < bounds.length; index++) {
    const from = bounds[index - 1];
    const to = bounds[index];
    if (from === to) continue;
    const zone = to <= (warningLow ?? -Infinity) || from >= (warningHigh ?? Infinity) ? "warning"
      : to <= (cautionLow ?? -Infinity) || from >= (cautionHigh ?? Infinity) ? "caution" : "normal";
    const previous = zones.at(-1);
    if (previous?.zone === zone) previous.to = to;
    else zones.push({ from, to, zone });
  }
  return zones;
}

export type SortDirection = "ascending" | "descending";

export interface SortState {
  key: string;
  direction: SortDirection;
}

type SortValue = string | number | null | undefined;

function sortKind(value: SortValue) {
  if (value == null || value === "" || Number.isNaN(value)) return 2;
  return typeof value === "number" ? 0 : 1;
}

export function sortRows<T>(
  rows: readonly T[],
  columns: readonly { key: string; sortValue?: (row: T) => SortValue }[],
  sort: SortState | null | undefined,
): T[] {
  const sortValue = sort && columns.find(column => column.key === sort.key)?.sortValue;
  if (!sortValue) return Array.from(rows);

  const direction = sort.direction === "descending" ? -1 : 1;
  const decorated = rows.map((row, index) => {
    const value = sortValue(row);
    return { row, index, value, kind: sortKind(value) };
  });
  decorated.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind - b.kind;
    if (typeof a.value === "number" && typeof b.value === "number" && a.kind === 0) {
      return (a.value < b.value ? -direction : a.value > b.value ? direction : 0) || a.index - b.index;
    }
    if (typeof a.value === "string" && typeof b.value === "string" && a.kind === 1) {
      return a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: "base" }) * direction || a.index - b.index;
    }
    return a.index - b.index;
  });
  return decorated.map(item => item.row);
}
