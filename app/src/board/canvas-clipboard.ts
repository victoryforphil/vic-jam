import { edgeEnd, endpointPoint } from "./geometry.ts";
import { withGroups } from "./groups.ts";
import type { Board, BoardEdge, BoardNode, Edit, Point } from "./model.ts";
import { carriedNodes, sectionBounds, sectionHasEndpoint, subtree } from "./sections.ts";
import { portableCanvasCopy } from "./canvas-transfer.ts";

const marker = "vicjam:canvas:v1:";

export type CanvasObjects = Pick<Board, "nodes" | "edges"> & { center: Point };
export type CanvasCopy = CanvasObjects & { text: string; boardId: string; detached: Set<string>; linkedNotes: boolean };
export type CanvasPaste = { copy: CanvasObjects; skipped?: string } | { error: string };

// Only the filtered copy outlives the source Editor. Never write a board payload to the OS or disk.
let portable: { text: string; paste: CanvasPaste } | undefined;

export function rememberCanvasCopy(copy: CanvasCopy) {
  portable = { text: copy.text, paste: portableCanvasCopy(copy) };
}

export function captureCanvasCopy(board: Board, selection: ReadonlySet<string>): CanvasCopy | undefined {
  // Expand only directly selected groups. A descendant must not drag outside group members into a copy.
  // A pinned note is a document of its own, so copying its host alone does not duplicate it.
  const ids = carriedNodes(board, withGroups(board.nodes, selection));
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
  const linkedNotes = sections.some(section => Boolean(section.notion?.ref));
  const nodes = board.nodes.filter(node => ids.has(node.id)).map(({ parentId, pinnedTo, notion, ...node }) => ({
    ...node, parentId: parentId && ids.has(parentId) ? parentId : undefined,
    ...(pinnedTo && ids.has(pinnedTo) && { pinnedTo }),
    // A protected Notion source belongs to its original object. Keep a card as a relinkable placeholder.
    ...(notion?.mode && { notion: { mode: notion.mode } }),
  }));
  const detached = new Set<string>();
  const edges = board.edges.filter(edge => selection.has(edge.id) || internal(edge)).map(edge => {
    const copy = { ...edge };
    for (const end of ["from", "to"] as const) {
      const id = copy[end];
      if (typeof id !== "string" || ids.has(id)) continue;
      detached.add(edge.id);
      copy[end] = endpointPoint(edgeEnd(edge, end, byId));
      delete copy[`${end}Side`];
      delete copy[`${end}Pin`];
      delete copy[`${end}At`];
    }
    return copy;
  });
  if (!nodes.length && !edges.length) return;
  const { x, y, width, height } = sectionBounds({ ...board, nodes, edges });
  return structuredClone({
    text: marker + crypto.randomUUID(), boardId: board.id, nodes, edges, detached, linkedNotes,
    center: { x: x + width / 2, y: y + height / 2 },
  });
}

// Always require the marker actually read from the OS, even when pasting in the source editor.
export function readCanvasCopy(text: string, boardId: string, local?: CanvasCopy): CanvasPaste | undefined {
  if (!text.startsWith(marker)) return;
  if (local?.text === text && local.boardId === boardId) return { copy: local };
  if (portable?.text === text) return portable.paste;
  return { error: "Canvas copy unavailable. Copy again and switch drawings in this same tab or app window." };
}

export function canvasPasteEdits(copy: CanvasObjects, at: Point) {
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
    // The pasted label belongs to the pasted shape, never to the original.
    labelFor: node.labelFor ? ids.get(node.labelFor) : undefined,
    pinnedTo: node.pinnedTo ? ids.get(node.pinnedTo) : undefined,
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
