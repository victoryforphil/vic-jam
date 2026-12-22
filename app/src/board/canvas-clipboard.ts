import { edgeEnd, endpointPoint } from "./geometry.ts";
import { withGroups } from "./groups.ts";
import type { Board, BoardEdge, BoardNode, Edit, Point } from "./model.ts";
import { movingNodes, sectionBounds, sectionHasEndpoint, subtree } from "./sections.ts";

const marker = "vicjam:canvas:v1:";

type CanvasCopy = {
  text: string;
  boardId: string;
  nodes: BoardNode[];
  edges: BoardEdge[];
  center: Point;
};

export function captureCanvasCopy(board: Board, selection: ReadonlySet<string>): CanvasCopy | undefined {
  // Expand only directly selected groups. A descendant must not drag outside group members into a copy.
  const ids = movingNodes(board, withGroups(board.nodes, selection));
  const byId = new Map(board.nodes.map(node => [node.id, node]));
  const sections = board.nodes.filter(node => node.type === "section" && ids.has(node.id));
  const sectionIds = new Map<string, Set<string>>();
  function internal(edge: BoardEdge) {
    if (typeof edge.from === "string" && typeof edge.to === "string") return ids.has(edge.from) && ids.has(edge.to);
    const ends = [edge.from, edge.to];
    if (ends.some(end => typeof end === "string" && !ids.has(end))) return false;
    // Free ends only count as section content if both ends belong to the same copied section.
    return sections.some(section => {
      if (ends.some(end => typeof end !== "string" && !sectionHasEndpoint(section, ids, end))) return false;
      let contents = sectionIds.get(section.id);
      if (!contents) sectionIds.set(section.id, contents = subtree(board, section.id));
      return ends.every(end => sectionHasEndpoint(section, contents, end));
    });
  }
  const nodes = board.nodes.filter(node => ids.has(node.id)).map(({ parentId, notion, ...node }) => ({
    ...node, parentId: parentId && ids.has(parentId) ? parentId : undefined,
    // A protected Notion source belongs to its original object. Keep a card as a relinkable placeholder.
    ...(notion?.mode && { notion: { mode: notion.mode } }),
  }));
  const edges = board.edges.filter(edge => selection.has(edge.id) || internal(edge)).map(edge => {
    const copy = { ...edge };
    for (const end of ["from", "to"] as const) {
      const id = copy[end];
      if (typeof id !== "string" || ids.has(id)) continue;
      copy[end] = endpointPoint(edgeEnd(edge, end, byId));
      delete copy[`${end}Side`];
      delete copy[`${end}Pin`];
    }
    return copy;
  });
  if (!nodes.length && !edges.length) return;
  const { x, y, width, height } = sectionBounds({ ...board, nodes, edges });
  return structuredClone({
    text: marker + crypto.randomUUID(), boardId: board.id, nodes, edges,
    center: { x: x + width / 2, y: y + height / 2 },
  });
}

// The OS clipboard holds only a versioned marker, never board contents, links or assets.
// A foreign or malformed marker is rejected; newer external data can never trigger this copy.
export function readCanvasCopy(text: string, boardId: string, copy?: CanvasCopy) {
  if (!text.startsWith(marker)) return undefined;
  return copy?.text === text && copy.boardId === boardId ? copy : null;
}

export function canvasPasteEdits(copy: CanvasCopy, at: Point) {
  const ids = new Map(copy.nodes.map(node => [node.id, crypto.randomUUID()]));
  const groups = new Map<string, string>();
  function groupId(id: string) {
    if (!groups.has(id)) groups.set(id, crypto.randomUUID());
    return groups.get(id)!;
  }
  function translate({ x, y }: Point) {
    return { x: at.x + (x - copy.center.x), y: at.y + (y - copy.center.y) };
  }
  const nodes: BoardNode[] = copy.nodes.map(node => ({
    ...node, ...translate(node), id: ids.get(node.id)!,
    parentId: node.parentId ? ids.get(node.parentId) : undefined,
    groupId: node.groupId ? groupId(node.groupId) : undefined,
  }));
  const edges: BoardEdge[] = copy.edges.map(edge => ({
    ...edge, id: crypto.randomUUID(),
    from: typeof edge.from === "string" ? ids.get(edge.from)! : translate(edge.from),
    to: typeof edge.to === "string" ? ids.get(edge.to)! : translate(edge.to),
  }));
  // No placement edits: only copied parents count, and pasted sections cannot adopt originals.
  const edits: Edit[] = [
    ...nodes.map(node => ({ type: "create" as const, node })),
    ...edges.map(edge => ({ type: "connect" as const, edge })),
  ];
  return { edits, ids: new Set([...nodes, ...edges].map(item => item.id)) };
}
