import { getBlockInfoFromSelection, getBlockInfoNearPos } from "@blocknote/core";
import { NodeSelection, Selection, TextSelection, type EditorState } from "prosemirror-state";

export function selectedNotesTable(state: EditorState) {
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.node.firstChild?.type.name === "table") {
    return selection.node.attrs.id as string;
  }
}

export function notesTableAtCaret(state: EditorState) {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return;
  const info = getBlockInfoFromSelection(state);
  if (info.hasContent && info.blockNoteType === "table" &&
      selection.from >= info.contentStart && selection.from <= info.contentEnd) {
    return info.block.node.attrs.id as string;
  }
}

export function notesTableBoundary(state: EditorState, direction: -1 | 1) {
  const { doc, selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return;
  const { $cursor } = selection;
  if (!$cursor || $cursor.parentOffset !== (direction < 0 ? 0 : $cursor.parent.content.size)) return;

  const info = getBlockInfoFromSelection(state);
  if (!info.hasContent) return;
  if (info.blockNoteType === "table") {
    // An empty cell is still an editing target, especially just after clearing it.
    if (!$cursor.parent.content.size) return;
    const edge = direction < 0 ? info.contentStart : info.contentEnd;
    if (Selection.findFrom(doc.resolve(edge), -direction, true)?.from === $cursor.pos) {
      return info.block.node.attrs.id as string;
    }
    return;
  }
  const edge = direction < 0 ? info.block.beforePos : info.content.afterPos;
  const next = Selection.findFrom(doc.resolve(edge), direction, true);
  if (!next) return;
  const neighbor = getBlockInfoNearPos(state, next.from);
  if (neighbor.blockNoteType === "table") return neighbor.block.node.attrs.id as string;
}
