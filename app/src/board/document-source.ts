import { boardService } from "./cloud.ts";
import { boardFiles } from "./files.ts";
import { localImage } from "./images.ts";
import type { Board } from "./model.ts";
import { webBoardStore } from "./web-board-store.ts";

/** A drawing listed in Documents. Recovery copies are found by their journal key. */
export type DocumentRef = { kind: "cloud"; id: string } | { kind: "local"; id: string } | { kind: "recovery"; id: string; key: string };

// Reads a listed drawing for a preview or a JSON copy, without opening it, adding it to Recents or taking over the
// baseline this tab saves against. Cloud drawings come only from the signed-in, no-store board routes.
export async function readDocument(document: DocumentRef, signal?: AbortSignal): Promise<Board> {
  if (document.kind === "cloud") return boardService(location.origin).edit.read(document.id, signal);
  const board = document.kind === "local" ? boardFiles.peek(document.id)
    : webBoardStore().recoveries().find(row => row.key === document.key)?.board;
  if (!board) throw new Error("This drawing couldn’t be read.");
  return board;
}

export function readDocumentImage(document: DocumentRef, asset: string, signal?: AbortSignal): Promise<Blob> {
  const cloud = () => boardService(location.origin).edit.readImage(document.id, asset, signal);
  if (document.kind === "cloud") return cloud();
  // A recovery copy can show an image that was only ever stored with its cloud drawing.
  return document.kind === "recovery" ? localImage(asset).catch(cloud) : localImage(asset);
}
