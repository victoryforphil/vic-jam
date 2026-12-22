import type { Edit } from "./model.ts";

const fields: Record<Edit["type"], readonly string[]> = {
  create: ["node"], connect: ["edge"], move: ["id", "x", "y"], reorderNodes: ["ids"],
  label: ["id", "label"], delete: ["id"], updateNode: ["id", "patch"],
  updateEdge: ["id", "patch"], title: ["title"], saveDrawing: ["drawing"],
  renameDrawing: ["id", "name"], toggleShapeFave: ["key"],
};

// Check untyped JSON envelopes before passing them to the model's atomic editor.
export function readEditBatch(body: Record<string, unknown>): { baseRevision: number; edits: Edit[] } {
  const { baseRevision, edits } = body;
  if (typeof baseRevision !== "number" || !Number.isSafeInteger(baseRevision) || baseRevision < 0) {
    throw new Error("Expected a nonnegative baseRevision.");
  }
  if (!Array.isArray(edits) || !edits.length || edits.length > 256) throw new Error("Expected 1–256 edits.");
  for (const value of edits as unknown[]) {
    const edit = value as Record<string, unknown>;
    const keys = edit && typeof edit === "object" && !Array.isArray(edit) &&
      typeof edit.type === "string" && Object.hasOwn(fields, edit.type) && fields[edit.type as Edit["type"]];
    if (!keys || Object.keys(edit).some(key => key !== "type" && !keys.includes(key) &&
        !(edit.type === "delete" && key === "withContents")) || keys.some(key => !Object.hasOwn(edit, key))) {
      throw new Error("Invalid edit. Use the UI Edit contract; unknown fields are not ignored.");
    }
    if (edit.type === "delete" && edit.withContents !== undefined && typeof edit.withContents !== "boolean") {
      throw new Error("delete.withContents must be a boolean; omit it or use false to keep section contents.");
    }
    if (edit.type === "updateNode" || edit.type === "updateEdge") {
      if (!edit.patch || typeof edit.patch !== "object" || Array.isArray(edit.patch) || "id" in edit.patch) {
        throw new Error("A patch must be an object and cannot replace an ID.");
      }
    }
    if (edit.type === "reorderNodes" && (!Array.isArray(edit.ids) || !edit.ids.every((id: unknown) => typeof id === "string"))) {
      throw new Error("reorderNodes.ids must be an array of node IDs.");
    }
  }
  return { baseRevision, edits };
}
