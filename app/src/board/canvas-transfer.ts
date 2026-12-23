import type { CanvasCopy, CanvasPaste } from "./canvas-clipboard.ts";
import { validateBoard, type BoardEdge, type BoardNode, type Label, type Point } from "./model.ts";
import { sectionBounds } from "./sections.ts";

const maxObjects = 256;
const maxBytes = 1024 * 1024;
const worldLimit = 1e7;
const portableTypes: ReadonlySet<BoardNode["type"]> = new Set(["box", "diamond", "ellipse", "section", "symbol", "path", "code", "text", "table", "note"]);
const reviewGrant = /#view=[\w-]{1,128}\.[\da-f]{64}/i;
const hex = /^#[\da-f]{6}$/i;
// Visible labels can contain pasted URLs or raw Vic Jam grants. Inspect the whole label, not individual runs.
const referenceText = /(?:\/\/|\b(?:data|file|mailto):|\bwww\.|\bnotion\.(?:so|site|com)\b|\/b\/[\da-f]{8}-|#view=|\bn1\.eyJ|\b[\da-f]{64}\b)/i;

export function portableCanvasCopy(source: CanvasCopy): CanvasPaste {
  const skipped = new Set<string>();
  if (source.linkedNotes) skipped.add("linked Notion notes");
  function labelStyle({ label, marks, typeface, fontSize, runs }: Label): Label {
    if (referenceText.test(label)) {
      skipped.add("labels containing links or access codes");
      return { label: "", marks, typeface, fontSize };
    }
    return { label, marks, typeface, fontSize, runs: runs?.map(({ text, marks, typeface, fontSize, code, href }) => {
      if (href) skipped.add("label link targets");
      return { text, marks, typeface, fontSize, code };
    }) };
  }

  let bytes = 0;
  let count = 0;
  const encoder = new TextEncoder();
  const oversized = { error: "Too much canvas data to paste between drawings (limit: 256 objects and 1 MiB). Copy a smaller selection." };
  function include(item: BoardNode | BoardEdge) {
    if (++count > maxObjects || item.label.length > maxBytes) return false;
    bytes += encoder.encode(JSON.stringify(item)).length;
    return bytes <= maxBytes;
  }

  function bounded(...values: number[]) {
    if (!values.every(value => Math.abs(value) <= worldLimit)) throw new Error("geometry");
  }
  function checkPoint(point: Point, width = 1, height = 1) {
    bounded(point.x * width, point.y * height);
  }

  const nodes: BoardNode[] = [], edges: BoardEdge[] = [];
  try {
    for (const node of source.nodes) {
      const { id, type, x, y, width, height, parentId, groupId, labelFor, fill, path, stroke, symbol, appearance, source: code, language, cells, header,
        view, tableStyle, sheet, clean, collapsed, document, pinnedTo } = node;
      if (!portableTypes.has(type)) {
        skipped.add(type === "image" ? "images" : type === "drawing" ? "custom drawings" : node.notion ? "Notion cards" : "link cards");
        continue;
      }
      // Source is copied exactly or not at all. Access links never travel between drawings.
      if (code !== undefined && reviewGrant.test(code)) {
        skipped.add("code containing review links");
        continue;
      }
      // Cells are copied exactly or not at all, and access links never travel between drawings.
      if (cells?.some(row => row.some(cell => reviewGrant.test(cell)))) {
        skipped.add("tables containing review links");
        continue;
      }
      // The text of a floating note is the note, so it follows the same rule. Section notes stay behind.
      const notes = type === "note" ? node.notes : undefined;
      if (notes && (reviewGrant.test(notes) || /\bn1\.eyJ/.test(notes))) {
        skipped.add("notes containing review links");
        continue;
      }
      if (node.notes && !notes) skipped.add("section notes");
      const color = fill && hex.test(fill) ? fill : undefined;
      if (fill && !color) skipped.add("unsupported fills");
      bounded(x, y, width, height, sheet?.width ?? 0, sheet?.height ?? 0, collapsed ?? 0, document?.width ?? 0, document?.height ?? 0);
      for (const point of path?.points ?? []) {
        checkPoint(point, width, height);
        if (point.in) checkPoint(point.in, width, height);
        if (point.out) checkPoint(point.out, width, height);
      }
      const label = labelStyle(node);
      if (type === "text" && !label.label) continue;
      const eligible = { id, type, x, y, width, height, parentId, groupId, labelFor, fill: color, path, stroke, symbol, appearance,
        source: code, language, cells, header, view, tableStyle, sheet, clean, collapsed, notes, document, pinnedTo, ...label };
      if (!include(eligible)) return oversized;
      nodes.push(eligible);
    }
    const ids = new Set(nodes.map(node => node.id));
    // A label whose shape is not coming along is just text.
    for (const node of nodes) if (node.labelFor && !ids.has(node.labelFor)) delete node.labelFor;
    for (const node of nodes) if (node.pinnedTo && !ids.has(node.pinnedTo)) delete node.pinnedTo;
    for (const edge of source.edges) {
      const { id, from, to, fromSide, toSide, fromPin, toPin, fromAt, toAt, route, color,
        lineWidth, lineStyle, startMarker, endMarker, bend, bendAt } = edge;
      if (source.detached.has(id) || [from, to].some(end => typeof end === "string" && !ids.has(end))) {
        skipped.add("connectors to excluded objects");
        continue;
      }
      if (typeof from !== "string") checkPoint(from);
      if (typeof to !== "string") checkPoint(to);
      const eligible = { id, from, to, fromSide, toSide, fromPin, toPin, fromAt, toAt, route, color,
        lineWidth, lineStyle, startMarker, endMarker, bend, bendAt, ...labelStyle(edge) };
      if (!include(eligible)) return oversized;
      edges.push(eligible);
    }
    const omitted = [...skipped].join(", ");
    if (!count) return { error: `Nothing can be pasted into another drawing. Skipped: ${omitted}.` };
    const board = validateBoard({ formatVersion: 1, id: "canvas-copy", title: "", revision: 0, nodes, edges });
    const { x, y, width, height } = sectionBounds(board);
    return { copy: { nodes: board.nodes, edges: board.edges, center: { x: x + width / 2, y: y + height / 2 } }, skipped: omitted || undefined };
  } catch {
    return { error: "This selection has unsupported geometry or canvas data. Nothing was pasted." };
  }
}
