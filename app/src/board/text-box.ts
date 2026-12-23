import type { Board, BoardNode, Label, Point } from "./model.ts";
import type { TextBlock } from "./text-blocks.ts";
import { placementEdits, resizeEdits } from "./sections.ts";

export const textMinWidth = 88;
export const textMinHeight = 36;
export const textInset = { x: 11, y: 6 };
export const textLineHeight = 1.35;

export function draftText(at: Point, width = 240): BoardNode {
  return { ...at, id: crypto.randomUUID(), type: "text", width: Math.max(textMinWidth, width), height: textMinHeight, label: "" };
}

/** An uncommitted placement never enters the board, storage or history. */
export function textEdits(board: Board, draft: BoardNode, label: (Label & { blocks?: TextBlock[] }) | undefined, height: number) {
  if (!label) return [];
  const previous = board.nodes.find(node => node.id === draft.id);
  if (!label.label.trim()) return previous?.type === "text" ? [{ type: "delete" as const, id: draft.id }] : [];
  const patch = { label: label.label, marks: label.marks, typeface: label.typeface, fontSize: label.fontSize, runs: label.runs, blocks: label.blocks,
    width: previous?.width ?? draft.width, height };
  return previous?.type === "text" ? resizeEdits(board, previous, patch) : placementEdits(board, { ...draft, ...patch });
}
