// How the Table view lays out its cells. One rule decides wrapping, column widths and row heights, and
// nothing here touches the DOM, so the panel, SVG, PNG, the CLI, MCP and the Worker agree on the size.
// The stored `width` and `height` of a Table-view node are the result of this function.
import type { Cells, TableStyle } from "./table.ts";

/** Text is 13 px with an 18 px line. A cell has a 1 px rule on its right and bottom. */
export const tableType = { size: 13, line: 18, rule: 1, border: 1 } as const;
export const tablePadding = { comfortable: { x: 10, y: 7 }, compact: { x: 8, y: 4 } } as const;
/** The narrowest a column gets before the table grows instead. */
export const tableMinColumn = 56;
/** A long unbroken word asks for at most this much before it breaks between characters. */
const wordAllowance = 96;
export const tableFace = '"IBM Plex Sans", system-ui, sans-serif';

export interface TableLayout {
  /** The node's width and height. Both include the 1 px border of the card. */
  width: number;
  height: number;
  /** Column widths and row heights, rules included, inside the border. */
  columns: number[];
  rows: number[];
  lefts: number[];
  tops: number[];
  /** `lines[row][column]`: the text of each cell, already broken to fit. */
  lines: string[][][];
  padX: number;
  padY: number;
}

// Widths are in ems and a little wider than IBM Plex Sans, so real text always fits what is reserved.
const narrow = new Set([..."iljI.,:;'!|`"]);
const slim = new Set([..."()[]{}/\\-\"frt"]);
const broad = new Set([..."mwMW@%&"]);
function glyph(char: string) {
  const code = char.codePointAt(0)!;
  if (code === 32) return 0.3;
  if (code < 0x80) {
    if (narrow.has(char)) return 0.34;
    if (slim.has(char)) return 0.44;
    if (broad.has(char)) return 0.95;
    if (code >= 65 && code <= 90) return 0.72;
    if (code >= 48 && code <= 57) return 0.62;
    return 0.58;
  }
  if ((code >= 0x300 && code <= 0x36f) || (code >= 0x200b && code <= 0x200f) || (code >= 0xfe00 && code <= 0xfe0f)) return 0;
  // Fullwidth forms, CJK, Hangul, kana and emoji take a whole em.
  if (code >= 0x1100 && (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0x1f000 && code <= 0x1faff) || (code >= 0x20000 && code <= 0x3ffff))) return 1.1;
  return 0.64;
}

const bold = 1.08;
const widths = new Map<string, number>();
function advance(char: string, heavy: boolean) {
  const key = heavy ? "b" + char : char;
  let width = widths.get(key);
  if (width === undefined) {
    width = glyph(char) * tableType.size * (heavy ? bold : 1);
    if (widths.size < 4096) widths.set(key, width);
  }
  return width;
}

/** The width of one line of text. */
export function textWidth(text: string, heavy = false) {
  let total = 0;
  for (const char of text) total += advance(char, heavy);
  return total;
}

const tabs = (text: string) => text.replaceAll("\t", "    ");

/** Break text at spaces to fit `room`, and inside a word that is longer than the room. Line breaks stay. */
export function wrapText(text: string, room: number, heavy = false): string[] {
  const lines: string[] = [];
  for (const paragraph of tabs(text).split(/\r\n?|\n/)) {
    let line = "", used = 0;
    const push = () => { lines.push(line.replace(/ +$/, "")); line = ""; used = 0; };
    for (const token of paragraph.match(/ +|[^ ]+/g) ?? []) {
      const size = textWidth(token, heavy);
      if (used + size <= room) { line += token; used += size; continue; }
      if (token[0] === " ") { if (line) push(); continue; }
      if (line) push();
      if (size <= room) { line = token; used = size; continue; }
      // A word wider than the whole line breaks between characters.
      for (const char of token) {
        const w = advance(char, heavy);
        if (used + w > room && line) push();
        line += char;
        used += w;
      }
    }
    push();
  }
  return lines;
}

/** Every second body row, counted from below the header. */
export const isBand = (row: number, header: boolean) => row > 0 && (row - (header ? 1 : 0)) % 2 === 1;

interface Fit { cells: Cells; header?: boolean; width: number; tableStyle?: TableStyle }

const cache = new WeakMap<Cells, Map<string, TableLayout>>();

/**
 * Lay out a table in `width`. When all text fits on its own lines, columns share the width in
 * proportion to it. Otherwise short columns get their full width first and the longest ones wrap. No column is
 * narrower than 56 or than its longest word (up to 96), and rows grow to hold the wrapped text.
 * When the columns cannot all fit even at that least width, the table grows to the width they need.
 */
export function fitTable({ cells, header, width, tableStyle }: Fit): TableLayout {
  const density = tableStyle?.density === "compact" ? "compact" : "comfortable";
  const key = `${Math.round(width)}|${header ? 1 : 0}|${density}`;
  const known = cache.get(cells)?.get(key);
  if (known) return known;

  const { x: padX, y: padY } = tablePadding[density];
  const chrome = padX * 2 + tableType.rule, edge = tableType.border * 2;
  const columns = cells[0].length;
  const want = Array<number>(columns).fill(0), least = Array<number>(columns).fill(0);
  cells.forEach((row, r) => row.forEach((text, c) => {
    const heavy = !!header && r === 0;
    for (const line of tabs(text).split(/\r\n?|\n/)) {
      const own = textWidth(line, heavy);
      if (own > want[c]) want[c] = own;
      for (const word of line.match(/[^ ]+/g) ?? []) {
        const size = textWidth(word, heavy);
        if (size > least[c]) least[c] = size;
      }
    }
  }));
  const ask = want.map(size => Math.max(tableMinColumn, Math.ceil(size) + chrome));
  const floor = least.map(size => Math.max(tableMinColumn, Math.min(Math.ceil(size) + chrome, wordAllowance)));
  const room = Math.max(1, Math.round(width) - edge);
  const sumAsk = ask.reduce((a, b) => a + b, 0), sumFloor = floor.reduce((a, b) => a + b, 0);

  let sizes: number[];
  if (sumFloor >= room) sizes = floor;
  else if (sumAsk <= room) sizes = ask.map(size => Math.floor(size * room / sumAsk));
  else {
    // Raise one shared limit as far as the room allows. Short columns get all they ask for before a long one takes more.
    const upTo = (limit: number) => floor.map((size, c) => Math.max(size, Math.min(ask[c], limit)));
    let low = 0, high = room;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (upTo(middle).reduce((a, b) => a + b, 0) <= room) low = middle;
      else high = middle - 1;
    }
    sizes = upTo(low);
  }
  // Whatever flooring left over goes to the widest column, so the columns end exactly at the width.
  const total = Math.max(room, sumFloor);
  const spare = total - sizes.reduce((a, b) => a + b, 0);
  if (spare > 0) {
    let widest = 0;
    sizes.forEach((size, c) => { if (size > sizes[widest]) widest = c; });
    sizes[widest] += spare;
  }

  const lines = cells.map((row, r) => row.map((text, c) => wrapText(text, sizes[c] - chrome, !!header && r === 0)));
  const rows = lines.map(row => Math.max(...row.map(cell => cell.length)) * tableType.line + padY * 2 + tableType.rule);
  const lefts: number[] = [], tops: number[] = [];
  let at = 0;
  for (const size of sizes) { lefts.push(at); at += size; }
  at = 0;
  for (const size of rows) { tops.push(at); at += size; }
  const layout = { width: total + edge, height: at + edge, columns: sizes, rows, lefts, tops, lines, padX, padY };
  let byKey = cache.get(cells);
  if (!byKey) cache.set(cells, byKey = new Map());
  if (byKey.size > 8) byKey.clear();
  byKey.set(key, layout);
  return layout;
}
