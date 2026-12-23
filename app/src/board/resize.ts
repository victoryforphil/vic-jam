import { bounds, type Point } from "./geometry.ts";
import { linkCardHeight } from "./links.ts";
import { fitNote, type NoteView } from "./board-note.ts";
import type { BoardNode } from "./model.ts";
import { isIcon, shapeAsset } from "./shapes.ts";
import { tableSize } from "./table.ts";
import { fitTable } from "./table-layout.ts";
import { textMinWidth } from "./text-box.ts";

export const corners = ["nw", "ne", "se", "sw"] as const;
export type Corner = typeof corners[number];

/** One scale for both sides, whichever way the corner is dragged. */
export const keepsProportions = (node: BoardNode) =>
  node.type === "image" || node.type === "drawing" || shapeAsset(node)?.resize === "proportional";

function resizeSize(node: BoardNode, dx: number, dy: number) {
  if (node.type === "image" || node.type === "drawing") {
    // Project the pointer onto the painted diagonal, including the mat on a framed image.
    const box = bounds(node);
    const distance = dx * box.width + dy * box.height;
    const minScale = node.type === "drawing" ? 8 / Math.max(node.width, node.height) : 48 / Math.min(node.width, node.height);
    const scale = Math.max(minScale, 1 + distance / (box.width ** 2 + box.height ** 2));
    return { width: node.width * scale, height: node.height * scale };
  }
  const asset = shapeAsset(node);
  if (asset?.resize === "proportional") {
    const size = Math.max(isIcon(asset) ? 24 : 44, node.width + Math.max(dx, dy));
    return { width: size, height: size };
  }
  if (node.type === "text") return { width: Math.max(textMinWidth, node.width + dx), height: node.height };
  // A Table's height is what its text needs at the width it is given. A folded panel keeps its title bar.
  if (node.type === "table" && node.view === "table") {
    const { width, height } = fitTable({ ...node, cells: node.cells!, width: node.width + dx });
    return { width, height };
  }
  if (node.type === "note") return fitNote(node.view as NoteView, { width: node.width + dx, height: node.height + dy });
  if (node.collapsed !== undefined) return { width: Math.max(node.type === "code" ? 240 : tableSize.minWidth, node.width + dx), height: node.height };
  const minWidth = node.type === "path" ? 1 : node.type === "link" ? 160 : node.type === "code" ? 240 : node.type === "table" ? tableSize.minWidth : 64;
  const minHeight = node.type === "path" ? 1 : node.type === "link" ? node.notion ? 112 : linkCardHeight(node.preview)
    : node.type === "code" ? 120 : node.type === "table" ? tableSize.minHeight : 44;
  return { width: Math.max(minWidth, node.width + dx), height: Math.max(minHeight, node.height + dy) };
}

export function resized(node: BoardNode, delta: Point, corner: Corner) {
  const { x, y, width, height } = node;
  if (!delta.x && !delta.y) return { x, y, width, height };
  const west = corner.endsWith("w"), north = corner.startsWith("n");
  const size = resizeSize(node, west ? -delta.x : delta.x, north ? -delta.y : delta.y);
  const before = bounds(node), after = bounds({ ...node, ...size });
  const matChange = before.x - after.x;
  return {
    ...size,
    x: x + matChange + (west ? before.width - after.width : 0),
    y: y + matChange + (north ? before.height - after.height : 0),
  };
}
