import { validateBoard, type Board } from "./model.ts";
import { sectionBounds, subtree } from "./sections.ts";

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// A link card's label is its source URL, not ordinary diagram text.
function graphLabel(type: string, label: string) {
  return type === "link" ? "" : label;
}

/** Read an authorized board snapshot, never the editor, asset store or share session. */
export function readGraph(snapshot: Board, sectionId?: string) {
  const board = validateBoard(snapshot);
  const section = sectionId === undefined ? null : { id: sectionId, bounds: sectionBounds(board, sectionId) };
  if (section && ![section.bounds.width, section.bounds.height].every(size => Number.isFinite(size) && size > 0)) {
    throw new Error("Section bounds cannot be represented");
  }
  const members = section && subtree(board, section.id);
  const external = new Set<string>();
  const assets = new Set<string>();
  const nodes = board.nodes.filter(node => !members || members.has(node.id)).map(node => {
    const { id, type, parentId, x, y, width, height, assetId } = node;
    if (parentId && members && !members.has(parentId)) external.add(parentId);
    if (assetId) assets.add(assetId);
    return {
      id, type, parentId: parentId ?? null, x, y, width, height,
      label: graphLabel(type, node.label), ...(assetId && { assetId }),
    };
  }).sort(byId);

  const edges = board.edges.filter(edge => !members || members.has(edge.from) || members.has(edge.to))
    .map(({ id, from, to, fromSide, toSide, route, label }) => {
      if (members && !members.has(from)) external.add(from);
      if (members && !members.has(to)) external.add(to);
      return { id, from, to, fromSide, toSide, route, label };
    }).sort(byId);

  return {
    graphVersion: 1 as const,
    boardId: board.id,
    revision: board.revision,
    section,
    nodes,
    edges,
    externalNodeIds: [...external].sort(),
    assets: [...assets].sort().map(id => ({ id, kind: "image" as const })),
  };
}

export function exportGraph(board: Board, sectionId?: string) {
  return JSON.stringify(readGraph(board, sectionId), null, 2) + "\n";
}
