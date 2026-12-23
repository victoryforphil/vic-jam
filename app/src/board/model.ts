import { codeBytes, codeLanguages, maxBoardCodeBytes, maxCodeBytes, type CodeLanguage } from "./code.ts";
import { checkCells, cellBytes, maxBoardTableBytes, tableAligns, tableLooks, type Cells, type TableAlign, type TableStyle } from "./table.ts";
import { fitTable } from "./table-layout.ts";
import { drawingTitle } from "./drawing-title.ts";
import type { VectorPath } from "./paths.ts";
import { fitNote, noteViews, type NoteView } from "./board-note.ts";
import { holdsLine, subtree } from "./sections.ts";
import { previewText, storedImage, website, type LinkPreview } from "./links.ts";
import { drawingKey, drawingSvg, drawingTypes, maxDrawingName, maxDrawingParts, maxDrawingPoints, type CustomDrawing, type DrawingPart } from "./custom-drawings.ts";
import { libraryAsset, shapeId } from "./shapes.ts";
import { isNotionHost, notionModes, notionRef, type NotionMode } from "./notion.ts";
import { readBlocks, type TextBlock } from "./text-blocks.ts";
import { backgrounds, canStyle, frames, hexColor, maxFrameWidth, type ShapeAppearance } from "./shape-appearance.ts";
import { lineMarkers, lineStyles, maxLineWidth, minLineWidth, normalizeLine, type LineMarker, type LineStyleName } from "./line-style.ts";

const nodeTypes = ["box", "diamond", "ellipse", "section", "image", "link", "symbol", "path", "drawing", "code", "text", "table", "note"] as const;
export const maxTextLength = 16_384;
const recentLimit = 20;
const drawingLimit = 128;
const sides = ["top", "bottom", "left", "right"] as const;
const routes = ["straight", "bent", "yarn"] as const;

export const labelMarks = ["Bold", "Italic", "Underline", "Strikethrough", "Uppercase"] as const;
export type LabelMark = typeof labelMarks[number];

export type Side = typeof sides[number];

export const typefaces = ["Simple", "Bookish", "Technical", "Scribbled", "Handwritten"] as const;
export interface Typography {
  typeface?: typeof typefaces[number];
  fontSize?: number;
}

export interface RunStyle extends Typography {
  marks?: LabelMark[];
  code?: true;
  href?: string;
}

export interface LabelRun extends RunStyle {
  text: string;
}

export interface Label extends Typography {
  label: string;
  marks?: LabelMark[];
  runs?: LabelRun[];
}

export interface BoardNode extends Label {
  id: string;
  type: typeof nodeTypes[number];
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string;
  fill?: string;
  appearance?: ShapeAppearance;
  assetId?: string;
  /** Library ID of a symbol node. Unknown IDs are kept and drawn as placeholders. */
  symbol?: string;
  /** The board-scoped definition used by a drawing instance. */
  drawingId?: string;
  /** Exact text of a code panel. Inert: never executed or rendered as markup. */
  source?: string;
  language?: CodeLanguage;
  /** A table's rows of plain-text cells, all the same length. Inert: never evaluated or rendered as markup. */
  cells?: Cells;
  /** The first row of a table is a header. */
  header?: true;
  /** A table drawn as a compact document table. Absent means the Sheet. Cells and header are the same either way.
   * A floating note always names one of its three views. The Markdown is the same in each. */
  view?: "table" | NoteView;
  /** Presentation of the Table view. Kept while the Sheet is showing. */
  tableStyle?: TableStyle;
  /** The Sheet's size, kept while the Table view shows so switching back restores it. */
  sheet?: { width: number; height: number };
  /** A code panel or table shows only its content. The controls come back with Show controls. */
  clean?: true;
  /** A code panel or Sheet folded to its title bar. The value is the height that Expand restores. */
  collapsed?: number;
  /** Exact Markdown source of a section's notes or of a floating note. */
  notes?: string;
  /** The size of a floating note's document, kept while its icon or title shows. */
  document?: { width: number; height: number };
  /** Notes only. The note moves with this node. It never changes the note's group or section. */
  pinnedTo?: string;
  /** Standalone text only: headings, lists and quotes for lines of `label`. A line without an entry is a paragraph. */
  blocks?: TextBlock[];
  /** Pen geometry in fractions of the box. */
  path?: VectorPath;
  stroke?: string;
  /** Nodes with the same ID are selected and moved together. */
  groupId?: string;
  /** Text only. Marks this text node as the movable label of the shape with this ID. It shares that shape's group. */
  labelFor?: string;
  framed?: true;
  preview?: LinkPreview;
  /** Only a sealed Worker reference, never a Notion URL or content. */
  notion?: { ref?: string; mode?: NotionMode };
}

export type Point = { x: number; y: number };
/** A spot on an element, as fractions of its width and height from the top left. */
export type Pin = Point;
/** A node ID, or an absolute board-space position with no node or side. */
export type EdgePosition = string | Point;

export interface BoardEdge extends Label {
  id: string;
  from: EdgePosition;
  to: EdgePosition;
  fromSide?: Side;
  toSide?: Side;
  route: typeof routes[number];
  /** A six-digit hex color. Absent means the default: red on yarn, the theme's wire color on other routes. */
  color?: string;
  /** Straight and bent only. Stroke thickness from 1 to 16. Absent means 2. */
  lineWidth?: number;
  /** Straight and bent only. Absent means solid. */
  lineStyle?: LineStyleName;
  /** Straight and bent only. Absent means none at the start and an arrow at the end. */
  startMarker?: LineMarker;
  endMarker?: LineMarker;
  /** Straight only. How far the curve bows from the chord, as a signed fraction of the chord length. Absent means a straight line. */
  bend?: number;
  /** Bent only. Where the middle segment sits between the two ends, from 0 to 1. Absent means halfway. */
  bendAt?: number;
  /** Straight and bent only, on an end with a side. Where it sits along that side, from 0 at the top or left to 1. Absent means the middle. */
  fromAt?: number;
  toAt?: number;
  /** Yarn only. A free pin replaces that end's side anchor; absent means docked. */
  fromPin?: Pin;
  toPin?: Pin;
}

export interface Board {
  formatVersion: 1;
  id: string;
  title: string;
  revision: number;
  nodes: BoardNode[];
  edges: BoardEdge[];
  customDrawings?: CustomDrawing[];
  shapePicker?: { recents: string[]; faves: string[] };
}

export function imageIds(board: Board) {
  return new Set(board.nodes.flatMap(node => node.assetId ? [node.assetId] : []));
}

export type Edit =
  | { type: "create"; node: BoardNode; rememberShape?: true }
  | { type: "connect"; edge: BoardEdge }
  | { type: "move"; id: string; x: number; y: number }
  | { type: "reorderNodes"; ids: string[] }
  | { type: "label"; id: string; label: string }
  | { type: "delete"; id: string; withContents?: boolean }
  | { type: "updateNode"; id: string; patch: Partial<Omit<BoardNode, "id">> }
  | { type: "updateEdge"; id: string; patch: Partial<Omit<BoardEdge, "id">> }
  | { type: "title"; title: string }
  | { type: "saveDrawing"; drawing: CustomDrawing }
  | { type: "renameDrawing"; id: string; name: string }
  | { type: "toggleShapeFave"; key: string };

export interface EditBatch {
  baseRevision: number;
  edits: readonly Edit[];
}

export function createBoard(title = drawingTitle(), id: string = crypto.randomUUID()): Board {
  return validateBoard({ formatVersion: 1, id, title, revision: 0, nodes: [], edges: [] });
}

function record(value: unknown, path: string, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object`);
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) throw new Error(`Unsupported field ${path}.${key}`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string") throw new Error(`${path} must be text`);
  return value;
}

function identifier(value: unknown, path: string): string {
  const id = text(value, path);
  if (!id.trim()) throw new Error(`${path} cannot be empty`);
  return id;
}

function choice<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  const match = options.find(option => option === value);
  if (!match) throw new Error(`${path} must be one of ${options.join(", ")}`);
  return match;
}

function coordinate(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be finite`);
  return value;
}

function readMarks(raw: unknown, path: string): { marks?: LabelMark[] } {
  if (raw === undefined) return {};
  if (!Array.isArray(raw) || raw.length > labelMarks.length || new Set(raw).size !== raw.length) {
    throw new Error(path + ".marks must contain unique label styles");
  }
  const marks = Array.from(raw, value => choice(value, path + ".marks", labelMarks));
  return marks.length ? { marks } : {};
}

function typography(raw: Record<string, unknown>, path: string): Typography {
  const result: Typography = {};
  if (raw.typeface !== undefined) result.typeface = choice(raw.typeface, path + ".typeface", typefaces);
  if (raw.fontSize !== undefined) {
    const size = coordinate(raw.fontSize, path + ".fontSize");
    if (!Number.isInteger(size) || size < 8 || size > 256) throw new Error(path + ".fontSize must be an integer from 8 to 256");
    result.fontSize = size;
  }
  return result;
}

export function safeLink(value: string) {
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\s\\\x00-\x1f\x7f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

const labelFields = ["label", "marks", "typeface", "fontSize", "runs"];

function readLabel(raw: Record<string, unknown>, path: string): Label {
  const label = text(raw.label, path + ".label");
  if (raw.runs === undefined) return { label, ...readMarks(raw.marks, path), ...typography(raw, path) };
  if (!Array.isArray(raw.runs) || !raw.runs.length || raw.runs.length > label.length ||
      raw.marks !== undefined || raw.typeface !== undefined || raw.fontSize !== undefined) {
    throw new Error(`${path}.runs must replace whole-label styles and cover the label`);
  }
  let offset = 0;
  const runs = Array.from(raw.runs, (value, index) => {
    const at = `${path}.runs[${index}]`;
    const data = record(value, at, ["text", "marks", "typeface", "fontSize", "code", "href"]);
    const part = text(data.text, at + ".text");
    if (!part || !label.startsWith(part, offset) || /[\ud800-\udfff]/u.test(part)) throw new Error(`${at} does not match label`);
    offset += part.length;
    const run: LabelRun = { text: part, ...readMarks(data.marks, at), ...typography(data, at) };
    if (data.code !== undefined) {
      if (data.code !== true) throw new Error(`${at}.code must be true`);
      run.code = true;
    }
    if (data.href !== undefined) {
      run.href = text(data.href, at + ".href");
      if (!safeLink(run.href)) throw new Error(`${at}.href must be an HTTP(S) URL without credentials`);
    }
    return run;
  });
  if (offset !== label.length) throw new Error(`${path}.runs do not cover label`);
  return { label, runs };
}

function readPath(value: unknown, path: string): VectorPath {
  const raw = record(value, path, ["points", "closed"]);
  if (!Array.isArray(raw.points) || raw.points.length < 2 || raw.points.length > 2000) throw new Error(`${path} needs 2 to 2000 points`);
  if (raw.closed !== undefined && raw.closed !== true) throw new Error(`${path}.closed must be true or absent`);
  function spot(value: unknown, at: string) {
    const { x, y } = record(value, at, ["x", "y"]);
    return { x: coordinate(x, at + ".x"), y: coordinate(y, at + ".y") };
  }
  const points = raw.points.map((value: unknown, i: number) => {
    const at = `${path}.points[${i}]`, point = record(value, at, ["x", "y", "in", "out"]);
    return { ...spot({ x: point.x, y: point.y }, at),
      ...(point.in !== undefined && { in: spot(point.in, at + ".in") }), ...(point.out !== undefined && { out: spot(point.out, at + ".out") }) };
  });
  return { points, ...(raw.closed && { closed: true as const }) };
}

function readAppearance(value: unknown, node: Parameters<typeof canStyle>[0], path: string): ShapeAppearance | undefined {
  if (value === undefined) return;
  if (!canStyle(node, "opacity")) throw new Error(`${path} is only for drawable shapes and text`);
  const raw = record(value, path, ["opacity", "background", "backgroundColor", "backgroundAlpha", "frame", "frameColor", "frameWidth"]);
  const a: ShapeAppearance = {};
  for (const key of ["opacity", "background", "backgroundColor", "backgroundAlpha", "frame", "frameColor", "frameWidth"] as const) {
    if (raw[key] === undefined) continue;
    const at = `${path}.${key}`;
    if (!canStyle(node, key)) throw new Error(`${at} is incompatible with this geometry`);
    if (key === "background") a.background = choice(raw[key], at, backgrounds);
    else if (key === "frame") a.frame = choice(raw[key], at, frames);
    else if (key === "backgroundColor" || key === "frameColor") {
      const color = text(raw[key], at);
      if (!hexColor.test(color)) throw new Error(`${at} must be a six-digit hex color`);
      a[key] = color;
    } else {
      const n = coordinate(raw[key], at);
      const min = key === "frameWidth" ? 1 : 0, max = key === "frameWidth" ? maxFrameWidth : 100;
      if ((key !== "frameWidth" && !Number.isInteger(n)) || n < min || n > max) throw new Error(`${at} must be from ${min} to ${max}`);
      a[key] = n;
    }
  }
  return Object.keys(a).length ? a : undefined;
}

/** A folded panel is its 34 px title bar and the 1 px border around it. */
export const collapsedHeight = 36;

function readTableStyle(value: unknown, cells: Cells, path: string): TableStyle | undefined {
  if (value === undefined) return undefined;
  const raw = record(value, path, ["look", "density", "align"]);
  const style: TableStyle = {};
  if (raw.look !== undefined) {
    const look = choice(raw.look, path + ".look", tableLooks);
    if (look !== "grid") style.look = look;
  }
  if (raw.density !== undefined) {
    if (raw.density !== "compact" && raw.density !== "comfortable") throw new Error(`${path}.density must be "compact" or "comfortable"`);
    if (raw.density === "compact") style.density = "compact";
  }
  if (raw.align !== undefined) {
    const given = raw.align;
    if (!Array.isArray(given)) throw new Error(`${path}.align must list an alignment for each column`);
    // One entry per column. Columns added without one read as left aligned, and extra entries drop.
    const align: TableAlign[] = Array.from({ length: cells[0].length }, (_, c) => given[c] === undefined ? "left"
      : choice(given[c], `${path}.align[${c}]`, tableAligns));
    if (align.some(item => item !== "left")) style.align = align;
  }
  return Object.keys(style).length ? style : undefined;
}

function readNode(value: unknown, index: number): BoardNode {
  const path = `nodes[${index}]`;
  const raw = record(value, path, ["id", "type", "x", "y", "width", "height", "parentId", "fill", "assetId", "symbol", "drawingId", "path", "stroke", "groupId", "labelFor", "framed", "notes", "preview", "notion", "source", "language", "cells", "header", "view", "tableStyle", "sheet", "clean", "collapsed", "appearance", "blocks", "document", "pinnedTo", ...labelFields]);
  const node: BoardNode = {
    id: identifier(raw.id, path + ".id"),
    type: choice(raw.type, path + ".type", nodeTypes),
    x: coordinate(raw.x, path + ".x"),
    y: coordinate(raw.y, path + ".y"),
    width: coordinate(raw.width, path + ".width"),
    height: coordinate(raw.height, path + ".height"),
    ...readLabel(raw, path),
  };
  if (node.width <= 0 || node.height <= 0) throw new Error(`${path} needs positive width and height`);
  if (node.type === "image") {
    if (typeof raw.assetId !== "string" || !/^[a-f0-9]{64}$/.test(raw.assetId)) throw new Error(`${path} needs an image asset ID`);
    node.assetId = raw.assetId;
  } else if (raw.assetId !== undefined) throw new Error(`${path} cannot reference an image`);
  if (node.type === "symbol") {
    if (typeof raw.symbol !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.symbol)) throw new Error(`${path} needs a symbol ID`);
    node.symbol = raw.symbol;
  } else if (raw.symbol !== undefined) throw new Error(`${path} cannot name a symbol`);
  if (node.type === "drawing") node.drawingId = identifier(raw.drawingId, `${path}.drawingId`);
  else if (raw.drawingId !== undefined) throw new Error(`${path} cannot reference a custom drawing`);
  if (node.type === "path") {
    node.path = readPath(raw.path, path + ".path");
    if (raw.stroke !== undefined) {
      if (typeof raw.stroke !== "string" || !/^#[0-9a-f]{6}$/i.test(raw.stroke)) throw new Error(`${path}.stroke must be a hex color`);
      node.stroke = raw.stroke;
    }
  } else if (raw.path !== undefined || raw.stroke !== undefined) throw new Error(`${path} is not a path`);
  if (node.type === "code") {
    // A panel's title is plain text, and its colors come from the theme.
    if (["fill", "marks", "typeface", "fontSize", "runs"].some(key => raw[key] !== undefined)) {
      throw new Error(`${path} code panels take a plain label and no fill`);
    }
    node.source = text(raw.source, path + ".source");
    // Never trim or normalize. Whitespace and line endings belong to the author.
    if (node.source.length > maxCodeBytes || codeBytes(node.source) > maxCodeBytes) {
      throw new Error(`${path}.source is over the 128 KiB code panel limit`);
    }
    node.language = choice(raw.language, path + ".language", codeLanguages);
  } else if (raw.source !== undefined || raw.language !== undefined) throw new Error(`${path} is not a code panel`);
  if (node.type === "table") {
    if (["fill", "marks", "typeface", "fontSize", "runs"].some(key => raw[key] !== undefined)) {
      throw new Error(`${path} tables take a plain label and no fill`);
    }
    node.cells = checkCells(raw.cells, path + ".cells");
    if (raw.header !== undefined) {
      if (typeof raw.header !== "boolean") throw new Error(`${path}.header must be true or false`);
      if (raw.header) node.header = true;
    }
    if (raw.view !== undefined) node.view = choice(raw.view, path + ".view", ["table"] as const);
    const style = readTableStyle(raw.tableStyle, node.cells!, path + ".tableStyle");
    if (style) node.tableStyle = style;
    if (raw.sheet !== undefined) {
      if (node.view !== "table") throw new Error(`${path}.sheet only belongs to a table in the Table view`);
      const sheet = record(raw.sheet, path + ".sheet", ["width", "height"]);
      node.sheet = { width: coordinate(sheet.width, path + ".sheet.width"), height: coordinate(sheet.height, path + ".sheet.height") };
      if (node.sheet.width <= 0 || node.sheet.height <= 0) throw new Error(`${path}.sheet needs positive width and height`);
    }
  } else if (["cells", "header", "tableStyle", "sheet"].some(key => raw[key] !== undefined)) throw new Error(`${path} is not a table`);
  if (node.type === "note") {
    // The first line of the Markdown is the title, and the colors come from the theme.
    if (node.label || ["fill", "marks", "typeface", "fontSize", "runs"].some(key => raw[key] !== undefined)) {
      throw new Error(`${path} notes take their title from the first line. Leave the label empty and unstyled.`);
    }
    node.view = raw.view === undefined ? "title" : choice(raw.view, path + ".view", noteViews);
    if (raw.document !== undefined) {
      if (node.view === "document") throw new Error(`${path}.document only belongs to a note that shows its icon or title`);
      const size = record(raw.document, path + ".document", ["width", "height"]);
      node.document = { width: coordinate(size.width, path + ".document.width"), height: coordinate(size.height, path + ".document.height") };
      if (node.document.width <= 0 || node.document.height <= 0) throw new Error(`${path}.document needs positive width and height`);
    }
    if (raw.pinnedTo !== undefined) node.pinnedTo = identifier(raw.pinnedTo, path + ".pinnedTo");
    Object.assign(node, fitNote(node.view, node));
  } else if (raw.document !== undefined || raw.pinnedTo !== undefined) throw new Error(`${path} is not a floating note`);
  else if (raw.view !== undefined && node.type !== "table") throw new Error(`${path} is not a table`);
  if (raw.clean !== undefined) {
    if (node.type !== "code" && node.type !== "table") throw new Error(`${path}.clean only applies to code panels and tables`);
    if (typeof raw.clean !== "boolean") throw new Error(`${path}.clean must be true or false`);
    if (raw.clean) node.clean = true;
  }
  if (raw.collapsed !== undefined) {
    if (node.type !== "code" && !(node.type === "table" && node.view !== "table")) throw new Error(`${path}.collapsed only applies to code panels and sheets`);
    const restore = coordinate(raw.collapsed, path + ".collapsed");
    if (restore < collapsedHeight) throw new Error(`${path}.collapsed must be the height to restore, at least ${collapsedHeight}`);
    node.collapsed = restore;
    node.height = collapsedHeight;
  }
  if (node.type === "table" && node.view === "table") {
    // The size is the layout of the cells in the width, so every client and output agrees without a DOM.
    const layout = fitTable({ cells: node.cells!, header: node.header, width: node.width, tableStyle: node.tableStyle });
    node.width = layout.width;
    node.height = layout.height;
  }
  if (raw.groupId !== undefined) node.groupId = identifier(raw.groupId, path + ".groupId");
  if (raw.labelFor !== undefined) {
    if (node.type !== "text") throw new Error(`${path}.labelFor is only for text nodes`);
    node.labelFor = identifier(raw.labelFor, path + ".labelFor");
  }
  if (raw.framed !== undefined) {
    if (node.type !== "image" || typeof raw.framed !== "boolean") throw new Error(`${path}.framed must be true or false on an image`);
    if (raw.framed) node.framed = true;
  }
  if (raw.parentId !== undefined) node.parentId = identifier(raw.parentId, path + ".parentId");
  if (node.type === "text" && (!node.label.trim() || node.label.length > maxTextLength ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u.test(node.label))) {
    throw new Error(`${path} needs text of at most ${maxTextLength} characters`);
  }
  if (raw.blocks !== undefined) {
    if (node.type !== "text") throw new Error(`${path}.blocks only structure standalone text`);
    const blocks = readBlocks(raw.blocks, node.label, path + ".blocks");
    if (blocks) node.blocks = blocks;
  }
  if (raw.fill !== undefined) {
    if (node.type === "text") throw new Error(`${path} sets text background through appearance`);
    node.fill = text(raw.fill, path + ".fill");
  }
  const appearance = readAppearance(raw.appearance, node, `${path}.appearance`);
  if (appearance) node.appearance = appearance;
  if (raw.notes !== undefined) {
    if (node.type !== "section" && node.type !== "note") throw new Error(`${path} cannot carry notes. Only sections and floating notes do.`);
    // Never trim or normalize. Line endings and trailing spaces belong to the author.
    const notes = text(raw.notes, path + ".notes");
    if (notes) node.notes = notes;
  }
  if (raw.notion !== undefined) {
    const notion = record(raw.notion, `${path}.notion`, ["ref", "mode"]);
    if (notion.ref !== undefined && (typeof notion.ref !== "string" || !notionRef.test(notion.ref))) {
      throw new Error(`${path} needs a sealed Notion reference`);
    }
    if (node.type === "section" && typeof notion.ref === "string" && notion.mode === undefined && raw.notes === undefined) {
      node.notion = { ref: notion.ref };
    } else if (node.type === "link" && node.label === "Notion page" && raw.preview === undefined &&
        !node.runs && !node.marks && !node.typeface && !node.fontSize) {
      node.notion = { ref: notion.ref as string | undefined, mode: choice(notion.mode, `${path}.notion.mode`, notionModes) };
    } else throw new Error(`${path} cannot carry this Notion reference`);
  } else if (node.type === "link") {
    const url = website(node.label);
    if (!url) throw new Error(`${path} needs an HTTP(S) source`);
    if (isNotionHost(url)) {
      // Legacy web cards did not have a protected Notion source. Re-link instead of keeping their URL or preview.
      const { runs, marks, typeface, fontSize, ...layout } = node;
      return { ...layout, label: "Notion page", notion: { mode: "title" } };
    }
  }
  if (raw.preview !== undefined) {
    if (node.type !== "link") throw new Error(`${path} is not a link`);
    const preview = record(raw.preview, path + ".preview", ["title", "description", "image"]);
    const title = previewText(preview.title, 160);
    const description = previewText(preview.description, 320);
    const image = storedImage(preview.image) ? preview.image : undefined;
    if (title || description || image) node.preview = { title, description, image };
  }
  return node;
}

function readPoint(value: unknown, path: string): Point {
  const raw = record(value, path, ["x", "y"]);
  return { x: coordinate(raw.x, path + ".x"), y: coordinate(raw.y, path + ".y") };
}

function readPin(value: unknown, path: string): Pin {
  const pin = readPoint(value, path);
  if (Math.min(pin.x, pin.y) < 0 || Math.max(pin.x, pin.y) > 1) throw new Error(`${path} must lie within its element, from 0 to 1`);
  return pin;
}

// Pins mean nothing on ordinary arrows, and neither do the yarn's saved looks on a thread. Reject them instead of saving hidden state.
function readLine(raw: Record<string, unknown>, path: string):
  Pick<BoardEdge, "color" | "fromPin" | "toPin" | "lineWidth" | "lineStyle" | "startMarker" | "endMarker" | "bend" | "bendAt" | "fromAt" | "toAt"> {
  const line: ReturnType<typeof readLine> = {};
  const yarn = raw.route === "yarn";
  for (const key of ["fromPin", "toPin"] as const) {
    if (raw[key] === undefined) continue;
    if (!yarn) throw new Error(`${path}.${key} needs the yarn route`);
    line[key] = readPin(raw[key], `${path}.${key}`);
  }
  if (raw.color !== undefined) {
    const color = text(raw.color, path + ".color");
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`${path}.color must be a six-digit hex color`);
    line.color = color;
  }
  for (const key of ["lineWidth", "lineStyle", "startMarker", "endMarker"] as const) {
    if (raw[key] !== undefined && yarn) throw new Error(`${path}.${key} needs the straight or bent route`);
  }
  if (raw.lineWidth !== undefined) {
    const width = coordinate(raw.lineWidth, path + ".lineWidth");
    if (width < minLineWidth || width > maxLineWidth) throw new Error(`${path}.lineWidth must be from ${minLineWidth} to ${maxLineWidth}`);
    line.lineWidth = width;
  }
  if (raw.lineStyle !== undefined) line.lineStyle = choice(raw.lineStyle, path + ".lineStyle", lineStyles);
  if (raw.startMarker !== undefined) line.startMarker = choice(raw.startMarker, path + ".startMarker", lineMarkers);
  if (raw.endMarker !== undefined) line.endMarker = choice(raw.endMarker, path + ".endMarker", lineMarkers);
  if (raw.bend !== undefined) {
    if (raw.route !== "straight") throw new Error(`${path}.bend needs the straight route`);
    const bend = coordinate(raw.bend, path + ".bend");
    if (Math.abs(bend) > 1) throw new Error(`${path}.bend must be from -1 to 1`);
    if (bend !== 0) line.bend = bend;
  }
  if (raw.bendAt !== undefined) {
    if (raw.route !== "bent") throw new Error(`${path}.bendAt needs the bent route`);
    const at = coordinate(raw.bendAt, path + ".bendAt");
    if (at < 0 || at > 1) throw new Error(`${path}.bendAt must be from 0 to 1`);
    if (at !== 0.5) line.bendAt = at;
  }
  for (const key of ["fromAt", "toAt"] as const) {
    if (raw[key] === undefined) continue;
    if (yarn) throw new Error(`${path}.${key} needs the straight or bent route`);
    const at = coordinate(raw[key], `${path}.${key}`);
    if (at < 0 || at > 1) throw new Error(`${path}.${key} must be from 0 to 1`);
    if (at !== 0.5) line[key] = at;
  }
  // Defaults carry no information. Dropping them keeps one saved form for each look.
  const normal = normalizeLine(line);
  return Object.fromEntries(Object.entries(normal).filter(([, value]) => value !== undefined));
}

function readEdge(value: unknown, index: number): BoardEdge {
  const path = `edges[${index}]`;
  const raw = record(value, path, ["id", "from", "to", "fromSide", "toSide", "route", "color", "fromPin", "toPin",
    "lineWidth", "lineStyle", "startMarker", "endMarker", "bend", "bendAt", "fromAt", "toAt", ...labelFields]);
  function endpoint(end: "from" | "to") {
    const side = `${end}Side`;
    if (typeof raw[end] === "string") return {
      position: identifier(raw[end], `${path}.${end}`), side: choice(raw[side], `${path}.${side}`, sides),
    };
    if (raw[side] !== undefined || raw[`${end}Pin`] !== undefined || raw[`${end}At`] !== undefined) {
      throw new Error(`${path}.${end} needs a node for a side, pin or position`);
    }
    return { position: readPoint(raw[end], `${path}.${end}`) };
  }
  const from = endpoint("from"), to = endpoint("to");
  return {
    id: identifier(raw.id, path + ".id"), from: from.position, to: to.position,
    ...(from.side && { fromSide: from.side }), ...(to.side && { toSide: to.side }),
    route: choice(raw.route, path + ".route", routes),
    ...readLine(raw, path),
    ...readLabel(raw, path),
  };
}

function checkParents(nodes: Map<string, BoardNode>) {
  // Avoid recursive traversal of arbitrarily deep section trees in imported files.
  const checked = new Set<string>();
  for (const start of nodes.values()) {
    const path = new Set<string>();
    let node = start;
    while (node.parentId && !checked.has(node.id)) {
      if (path.has(node.id)) throw new Error(`Section cycle at ${node.id}`);
      path.add(node.id);
      const parent = nodes.get(node.parentId);
      if (parent?.type !== "section") throw new Error(`${node.id} needs a section parent, found ${node.parentId}`);
      node = parent;
    }
    for (const id of path) checked.add(id);
  }
}

/** Shapes whose label can live in a grouped text node. Everything else keeps its own text. */
export const labelHostTypes = ["box", "diamond", "ellipse", "symbol"] as const;

// A movable label is a text node in its shape's group. Reject anything that could orphan or double it.
function checkLabels(nodes: Map<string, BoardNode>) {
  const claimed = new Set<string>();
  for (const node of nodes.values()) {
    if (!node.labelFor) continue;
    const host = nodes.get(node.labelFor);
    const path = `Label ${node.id}`;
    if (!host) throw new Error(`${path} names missing shape ${node.labelFor}`);
    if (!(labelHostTypes as readonly string[]).includes(host.type)) throw new Error(`${path} cannot label a ${host.type}`);
    if (claimed.has(host.id)) throw new Error(`${host.id} has more than one movable label`);
    claimed.add(host.id);
    if (!node.groupId || node.groupId !== host.groupId) throw new Error(`${path} must share the group of ${host.id}`);
    if (host.label || host.runs) throw new Error(`${host.id} has both its own label and a movable label`);
  }
}

// Nothing is inside a note and no note carries another, so pins cannot form a cycle.
function checkPins(nodes: Map<string, BoardNode>) {
  for (const node of nodes.values()) {
    if (!node.pinnedTo) continue;
    const host = nodes.get(node.pinnedTo);
    if (!host) throw new Error(`Note ${node.id} is pinned to missing item ${node.pinnedTo}`);
    if (host.type === "note") throw new Error(`Note ${node.id} cannot be pinned to another note`);
    if (host.labelFor) throw new Error(`Note ${node.id} cannot be pinned to label ${host.id}. Pin it to its shape.`);
  }
}

function drawingNumber(value: unknown, at: string) {
  const number = coordinate(value, at);
  if (Math.abs(number) > 1e7) throw new Error(`${at} is outside the supported drawing size`);
  return number;
}

function readDrawing(value: unknown, index: number): CustomDrawing {
  const at = `customDrawings[${index}]`;
  const raw = record(value, at, ["id", "name", "width", "height", "parts", "svg"]);
  const id = identifier(raw.id, `${at}.id`);
  const name = identifier(raw.name, `${at}.name`).trim();
  if (id.length > 80 || name.length > maxDrawingName) throw new Error(`${at} ID or name is too long`);
  const width = drawingNumber(raw.width, `${at}.width`), height = drawingNumber(raw.height, `${at}.height`);
  if (width <= 0 || height <= 0) throw new Error(`${at} needs positive width and height`);
  if (!Array.isArray(raw.parts) || !raw.parts.length || raw.parts.length > maxDrawingParts) {
    throw new Error(`${at} needs 1 to ${maxDrawingParts} vector parts`);
  }
  let points = 0;
  const parts = Array.from(raw.parts, (value, i): DrawingPart => {
    const path = `${at}.parts[${i}]`;
    const data = record(value, path, ["type", "x", "y", "width", "height", "label", "path", "fill", "stroke", "symbol", "appearance"]);
    const type = choice(data.type, `${path}.type`, drawingTypes);
    const x = drawingNumber(data.x, `${path}.x`), y = drawingNumber(data.y, `${path}.y`);
    const w = drawingNumber(data.width, `${path}.width`), h = drawingNumber(data.height, `${path}.height`);
    const label = text(data.label, `${path}.label`);
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height || label.length > 2000) {
      throw new Error(`${path} needs a bounded box and label`);
    }
    const part: DrawingPart = { type, x, y, width: w, height: h, label };
    for (const key of ["fill", "stroke"] as const) {
      if (data[key] === undefined) continue;
      const color = text(data[key], `${path}.${key}`);
      if (!/^#[0-9a-f]{6}$/i.test(color) || (key === "stroke" && type !== "path")) throw new Error(`${path}.${key} is not a supported color`);
      part[key] = color;
    }
    if (type === "path") {
      part.path = readPath(data.path, `${path}.path`);
      points += part.path.points.length;
      if (points > maxDrawingPoints) throw new Error(`${at} has too many Pen points`);
      for (const point of part.path.points) {
        for (const spot of [point, point.in, point.out]) if (spot) {
          drawingNumber(spot.x * w, `${path}.path.x`);
          drawingNumber(spot.y * h, `${path}.path.y`);
        }
      }
    } else if (data.path !== undefined) throw new Error(`${path} is not a Pen path`);
    if (type === "symbol") {
      const symbol = identifier(data.symbol, `${path}.symbol`);
      if (!libraryAsset(symbol)) throw new Error(`${path} needs a bundled symbol`);
      part.symbol = symbol;
    } else if (data.symbol !== undefined) throw new Error(`${path} is not a symbol`);
    const appearance = readAppearance(data.appearance, part, `${path}.appearance`);
    if (appearance) part.appearance = appearance;
    return part;
  });
  const geometry = { width, height, parts };
  const svg = drawingSvg(geometry);
  if (raw.svg !== svg) throw new Error(`${at}.svg must match its safe generated drawing`);
  return { id, name, ...geometry, svg };
}

function readPicker(value: unknown, known: (key: string) => boolean): Board["shapePicker"] {
  if (value === undefined) return;
  const raw = record(value, "shapePicker", ["recents", "faves"]);
  function keys(field: "recents" | "faves", limit: number) {
    const list = raw[field];
    if (!Array.isArray(list) || list.length > limit) throw new Error(`Invalid shapePicker.${field}`);
    const ids = Array.from(list, entry => identifier(entry, `shapePicker.${field}`));
    if (ids.some(id => !known(id)) || ids.length !== new Set(ids).size) throw new Error(`Invalid shapePicker.${field} IDs`);
    return ids;
  }
  const recents = keys("recents", recentLimit), faves = keys("faves", drawingLimit + 200);
  return recents.length || faves.length ? { recents, faves } : undefined;
}

export function validateBoard(value: unknown): Board {
  const raw = record(value, "board", ["formatVersion", "id", "title", "revision", "nodes", "edges", "customDrawings", "shapePicker"]);
  if (raw.formatVersion !== 1) throw new Error("Unsupported board formatVersion. Expected 1.");
  const id = identifier(raw.id, "board.id");
  const title = text(raw.title, "board.title");
  const revision = coordinate(raw.revision, "board.revision");
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Invalid board revision");
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) throw new Error("Expected nodes and edges arrays");
  const nodes = Array.from(raw.nodes, readNode);
  const edges = Array.from(raw.edges, readEdge);
  if (nodes.reduce((sum, node) => sum + (node.source === undefined ? 0 : codeBytes(node.source)), 0) > maxBoardCodeBytes) {
    throw new Error("Code panels are limited to 512 KiB per board");
  }
  if (nodes.reduce((sum, node) => sum + (node.cells === undefined ? 0 : cellBytes(node.cells)), 0) > maxBoardTableBytes) {
    throw new Error("Tables are limited to 512 KiB per board");
  }
  const drawings = raw.customDrawings === undefined ? [] : raw.customDrawings;
  if (!Array.isArray(drawings) || drawings.length > drawingLimit) {
    throw new Error(`A board can hold at most ${drawingLimit} custom drawings`);
  }
  const customDrawings = Array.from(drawings, readDrawing);
  const drawingIds = new Set(customDrawings.map(drawing => drawing.id));
  if (drawingIds.size !== customDrawings.length) throw new Error("Duplicate custom drawing ID");
  for (const node of nodes) {
    if (node.drawingId && !drawingIds.has(node.drawingId)) throw new Error(`Missing custom drawing ${node.drawingId}`);
  }
  const drawingKeys = new Set(customDrawings.map(drawing => drawingKey(drawing.id)));
  const shapePicker = readPicker(raw.shapePicker, key => drawingKeys.has(key) || /^[a-z0-9][a-z0-9-]{0,63}$/.test(key));
  const ids = new Set<string>();
  for (const item of [...nodes, ...edges]) {
    if (ids.has(item.id)) throw new Error(`Duplicate object ID ${item.id}`);
    ids.add(item.id);
  }
  const byId = new Map(nodes.map(node => [node.id, node]));
  checkParents(byId);
  checkLabels(byId);
  checkPins(byId);
  for (const edge of edges) {
    for (const endpoint of [edge.from, edge.to]) {
      if (typeof endpoint === "string" && !byId.has(endpoint)) throw new Error(`Edge ${edge.id} has missing endpoint ${endpoint}`);
      if (typeof endpoint === "string" && byId.get(endpoint)!.labelFor) throw new Error(`Edge ${edge.id} cannot attach to label ${endpoint}. Attach it to its shape.`);
    }
    if (typeof edge.from === "string" && edge.from === edge.to) throw new Error(`Edge ${edge.id} connects a node to itself`);
  }
  return { formatVersion: 1, id, title, revision, nodes, edges,
    ...(customDrawings.length && { customDrawings }), ...(shapePicker && { shapePicker }) };
}

function required<T>(items: Map<string, T>, id: string): T {
  const item = items.get(id);
  if (!item) throw new Error(`Unknown object ID ${id}`);
  return item;
}

// Apply to private maps and validate the resulting graph before returning anything.
export function applyBatch(board: Board, batch: EditBatch): Board {
  if (batch.baseRevision !== board.revision) {
    throw new Error(`Stale board revision ${batch.baseRevision}. Current revision is ${board.revision}.`);
  }
  if (!batch.edits.length) throw new Error("An edit batch cannot be empty");
  let nodes = new Map(board.nodes.map(node => [node.id, node]));
  const edges = new Map(board.edges.map(edge => [edge.id, edge]));
  let title = board.title;
  const customDrawings = new Map(board.customDrawings?.map(drawing => [drawing.id, drawing]));
  let { recents, faves } = board.shapePicker ?? { recents: [], faves: [] };

  for (const edit of batch.edits) {
    switch (edit.type) {
      case "create":
      case "connect": {
        const id = edit.type === "create" ? edit.node.id : edit.edge.id;
        if (nodes.has(id) || edges.has(id)) throw new Error(`Duplicate object ID ${id}`);
        if (edit.type === "create") {
          const node = edit.node;
          nodes.set(id, node);
          if (edit.rememberShape) {
            const builtin = shapeId(node);
            const key = node.drawingId ? drawingKey(node.drawingId) : builtin && libraryAsset(builtin) ? builtin : undefined;
            if (key) recents = [key, ...recents.filter(item => item !== key)].slice(0, recentLimit);
          }
        } else edges.set(id, edit.edge);
        break;
      }
      case "move":
        nodes.set(edit.id, { ...required(nodes, edit.id), x: edit.x, y: edit.y });
        break;
      case "reorderNodes": {
        if (edit.ids.length !== nodes.size || new Set(edit.ids).size !== nodes.size) {
          throw new Error("A layer order must list every node exactly once");
        }
        nodes = new Map(edit.ids.map(id => [id, required(nodes, id)]));
        break;
      }
      case "label":
        // Plain text replaces the structure too, as it replaces runs. Update label and blocks together to keep it.
        if (nodes.has(edit.id)) nodes.set(edit.id, { ...required(nodes, edit.id), label: edit.label, runs: undefined, blocks: undefined });
        else edges.set(edit.id, { ...required(edges, edit.id), label: edit.label, runs: undefined });
        break;
      case "updateNode":
        nodes.set(edit.id, { ...required(nodes, edit.id), ...edit.patch, id: edit.id });
        break;
      case "updateEdge":
        edges.set(edit.id, { ...required(edges, edit.id), ...edit.patch, id: edit.id });
        break;
      case "delete": {
        if (edges.delete(edit.id)) break;
        const removed = required(nodes, edit.id);
        const ids = removed.type === "section" && edit.withContents
          ? subtree({ nodes: [...nodes.values()] }, edit.id)
          : new Set([edit.id]);
        // A shape takes its movable label with it. A label alone leaves a shape that is not grouped with nothing.
        for (const node of nodes.values()) if (node.labelFor && ids.has(node.labelFor)) ids.add(node.id);
        const lone = [...ids].flatMap(id => {
          const host = nodes.get(nodes.get(id)?.labelFor ?? "");
          return host && !ids.has(host.id) ? [host] : [];
        });
        for (const id of ids) nodes.delete(id);
        // A pinned note outlives its host. It stays where it is, with its text, group and section.
        for (const node of nodes.values()) if (node.pinnedTo && ids.has(node.pinnedTo)) nodes.set(node.id, { ...node, pinnedTo: undefined });
        for (const host of lone) {
          if (host.groupId && ![...nodes.values()].some(node => node.id !== host.id && node.groupId === host.groupId)) {
            nodes.set(host.id, { ...host, groupId: undefined });
          }
        }
        for (const edge of edges.values()) {
          if ([edge.from, edge.to].some(end => typeof end === "string" && ids.has(end)) ||
            (edit.withContents && removed.type === "section" && holdsLine(removed, ids, edge))) edges.delete(edge.id);
        }
        if (removed.type === "section" && !edit.withContents) {
          for (const child of nodes.values()) {
            if (child.parentId === edit.id) nodes.set(child.id, { ...child, parentId: removed.parentId });
          }
        }
        break;
      }
      case "title":
        title = edit.title;
        break;
      case "saveDrawing":
        if (customDrawings.has(edit.drawing.id)) throw new Error("Duplicate custom drawing ID");
        customDrawings.set(edit.drawing.id, edit.drawing);
        break;
      case "renameDrawing":
        customDrawings.set(edit.id, { ...required(customDrawings, edit.id), name: edit.name });
        break;
      case "toggleShapeFave":
        faves = faves.includes(edit.key) ? faves.filter(key => key !== edit.key) : [...faves, edit.key];
        break;
      default:
        throw new Error("Unknown board edit");
    }
  }
  return validateBoard({
    ...board, title, revision: board.revision + 1, nodes: [...nodes.values()], edges: [...edges.values()],
    customDrawings: [...customDrawings.values()], shapePicker: { recents, faves },
  });
}

// Notes and code text are independent of canvas undo, which has no record of typing.
// A section, floating note or code panel that still exists keeps its own document.
export function keepDocuments(restored: Board, current: Board): Board {
  const documents = new Map(current.nodes.flatMap(({ id, type, notes, notion, source }): [string, Partial<BoardNode>][] =>
    type === "section" ? [[id, { notes, notion }]] : type === "note" ? [[id, { notes }]] : type === "code" ? [[id, { source }]] : []));
  return {
    ...restored,
    nodes: restored.nodes.map(node => documents.has(node.id) ? { ...node, ...documents.get(node.id) } : node),
  };
}

export function omitSectionNotes(board: Board, ids: ReadonlySet<string>): Board {
  if (!board.nodes.some(node => node.notes !== undefined && ids.has(node.id))) return board;
  return { ...board, nodes: board.nodes.map(node => ids.has(node.id) ? { ...node, notes: undefined } : node) };
}

export function undoBatch(current: Board, previous: Board): Board {
  if (current.id !== previous.id || current.revision !== previous.revision + 1) {
    throw new Error("Undo requires the immediately preceding revision of this board");
  }
  return validateBoard({ ...previous, revision: current.revision + 1 });
}
