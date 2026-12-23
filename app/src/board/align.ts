import type { Point } from "./geometry.ts";
import type { Board, BoardNode, Edit } from "./model.ts";
import { movingNodes, moveEdits } from "./sections.ts";
import { selectionBounds } from "./selection.ts";

export const alignCommands = [
  { align: "left", label: "Align left", axis: "x", part: 0 },
  { align: "center", label: "Align horizontal centers", axis: "x", part: 0.5 },
  { align: "right", label: "Align right", axis: "x", part: 1 },
  { align: "top", label: "Align top", axis: "y", part: 0 },
  { align: "middle", label: "Align vertical centers", axis: "y", part: 0.5 },
  { align: "bottom", label: "Align bottom", axis: "y", part: 1 },
] as const;

export type Align = typeof alignCommands[number]["align"];

/** What lines up: whole groups, and shapes or sections whose own section isn't selected too. */
export function alignUnits(nodes: BoardNode[], selection: ReadonlySet<string>): BoardNode[][] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const units = new Map<string, BoardNode[]>();
  for (const node of nodes) {
    if (!selection.has(node.id)) continue;
    let parent = node.parentId;
    while (parent && !selection.has(parent)) parent = byId.get(parent)?.parentId;
    if (parent) continue;
    const key = node.groupId ? `group:${node.groupId}` : `node:${node.id}`;
    const unit = units.get(key);
    if (unit) unit.push(node);
    else units.set(key, [node]);
  }
  return [...units.values()];
}

/** One batch, so one undo step. Empty when nothing would move. */
export function alignEdits(board: Board, selection: ReadonlySet<string>, align: Align): Edit[] {
  const { axis, part } = alignCommands.find(command => command.align === align)!;
  const units = alignUnits(board.nodes, selection);
  if (units.length < 2) return [];
  const line = (nodes: BoardNode[]) => {
    const box = selectionBounds(nodes, [], new Set(nodes.map(node => node.id)))!;
    return box[axis] + (axis === "x" ? box.width : box.height) * part;
  };
  const target = line(units.flat());
  const shifts = new Map<string, Point>();
  const owner = new Map(units.flatMap(unit => unit.map(node => [node.id, unit] as const)));
  for (const unit of units) {
    const shift = target - line(unit);
    // Centers can differ by a rounding error after an earlier align. That isn't a move.
    if (Math.abs(shift) < 1e-6) continue;
    for (const id of movingNodes(board, new Set(unit.map(node => node.id)))) {
      // A pinned note that is selected too lines up on its own.
      if (owner.has(id) && owner.get(id) !== unit) continue;
      shifts.set(id, axis === "x" ? { x: shift, y: 0 } : { x: 0, y: shift });
    }
  }
  return moveEdits(board, new Set(shifts.keys()), id => shifts.get(id)!, movingNodes(board, selection));
}
