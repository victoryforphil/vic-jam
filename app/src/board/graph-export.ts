import { validateBoard, type Board, type BoardNode, type BoardEdge, type Label } from "./model.ts";
import { threadColor } from "./yarn.ts";
import { noteTitle } from "./board-note.ts";
import { hideUrls } from "./links.ts";
import { shapeAsset } from "./shapes.ts";
import type { TextBlock } from "./text-blocks.ts";
import { sectionBounds, sectionHasEndpoint, subtree } from "./sections.ts";

export interface GraphV1 {
  graphVersion: 1;
  boardId: string;
  revision: number;
  section: { id: string; bounds: Pick<BoardNode, "x" | "y" | "width" | "height"> } | null;
  nodes: (Pick<BoardNode, "id" | "type" | "x" | "y" | "width" | "height" | "assetId" | "symbol" | "path" | "groupId" | "labelFor" | "drawingId" | "source" | "language" | "cells" | "view" | "tableStyle" | "clean" | "pinnedTo"> &
    Pick<Label, "label" | "runs"> & { blocks?: TextBlock[]; header?: boolean; collapsed?: true; parentId: string | null; symbolName?: string | null; drawingName?: string })[];
  edges: Pick<BoardEdge, "id" | "from" | "to" | "fromSide" | "toSide" | "route" | "label" | "runs" | "color" | "fromPin" | "toPin" |
    "lineWidth" | "lineStyle" | "startMarker" | "endMarker" | "bend" | "bendAt" | "fromAt" | "toAt">[];
  externalNodeIds: string[];
  assets: { id: string; kind: "image" }[];
}

function byId(a: { id: string }, b: { id: string }) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function graphLabel({ label, runs }: Label, type?: string) {
  // A link card's label is its source URL, not ordinary diagram text.
  if (type === "link") return { label: "" };
  if (!runs) return { label };
  // Keep visible text and formatting, never destinations (including signed URLs).
  return { label, runs: runs.map(({ text, marks, typeface, fontSize, code }) => ({
    text, marks, typeface, fontSize, code,
  })) };
}

/** Read an authorized board snapshot, never the editor, asset store or share session. */
export function readGraph(snapshot: Board, sectionId?: string): GraphV1 {
  const board = validateBoard(snapshot);
  const section = sectionId === undefined ? null : { id: sectionId, bounds: sectionBounds(board, sectionId) };
  if (section && ![section.bounds.width, section.bounds.height].every(size => Number.isFinite(size) && size > 0)) {
    throw new Error("Section bounds cannot be represented");
  }
  const frame = section && board.nodes.find(node => node.id === section.id)!;
  const members = frame && subtree(board, frame.id);
  const external = new Set<string>();
  const assets = new Set<string>();
  const drawings = new Map(board.customDrawings?.map(drawing => [drawing.id, drawing.name]));
  const nodes = board.nodes.filter(node => !members || members.has(node.id)).map(node => {
    const { id, type, parentId, x, y, width, height, assetId, symbol, path, groupId, labelFor, drawingId, source, language, cells, header,
      view, tableStyle, clean, collapsed, pinnedTo } = node;
    if (parentId && members && !members.has(parentId)) external.add(parentId);
    if (pinnedTo && members && !members.has(pinnedTo)) external.add(pinnedTo);
    if (assetId) assets.add(assetId);
    return {
      id, type, parentId: parentId ?? null, x, y, width, height,
      ...(type === "note" ? { label: hideUrls(noteTitle(node.notes)) } : graphLabel(node, type)), ...(node.blocks && { blocks: node.blocks }), ...(assetId && { assetId }), ...(path && { path }), ...(groupId && { groupId }), ...(labelFor && { labelFor }),
      // The name explains the ID without this library. Null means the ID is not in it.
      ...(symbol && { symbol, symbolName: shapeAsset(node)?.name ?? null }),
      ...(drawingId && { drawingId, drawingName: drawings.get(drawingId)! }),
      ...(type === "code" && { source, language }),
      ...(type === "table" && { cells, header: header === true, ...(view && { view }), ...(tableStyle && { tableStyle }) }),
      // The label above is the first line. As with section notes, the rest of the text stays on the board.
      ...(type === "note" && { view, ...(pinnedTo && { pinnedTo }) }),
      // How a panel presents itself. The content above is complete either way.
      ...(clean && { clean }), ...(collapsed !== undefined && { collapsed: true as const }),
    };
  }).sort(byId);

  const edges = board.edges.filter(edge => !frame || !members || [edge.from, edge.to].some(end => sectionHasEndpoint(frame, members, end)))
    .map(edge => {
      const { id, from, to, fromSide, toSide, route } = edge;
      for (const end of [from, to]) if (members && typeof end === "string" && !members.has(end)) external.add(end);
      // Color and pins are the whole saved state of a thread. Sag and swing are derived, never exported.
      // Other routes list only what was authored. Absent style and route fields mean the defaults.
      const { fromPin, toPin, color, lineWidth, lineStyle, startMarker, endMarker, bend, bendAt, fromAt, toAt } = edge;
      return {
        id, from, to, fromSide, toSide, route,
        ...(route === "yarn" ? { color: threadColor(color), ...(fromPin && { fromPin }), ...(toPin && { toPin }) }
          : { ...(color && { color }), ...(lineWidth !== undefined && { lineWidth }), ...(lineStyle && { lineStyle }),
            ...(startMarker && { startMarker }), ...(endMarker && { endMarker }),
            ...(bend !== undefined && { bend }), ...(bendAt !== undefined && { bendAt }),
            ...(fromAt !== undefined && { fromAt }), ...(toAt !== undefined && { toAt }) }),
        ...graphLabel(edge),
      };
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
