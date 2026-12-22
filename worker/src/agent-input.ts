import { readEditBatch } from "../../app/src/board/edit-input.ts";
import type { Edit } from "../../app/src/board/model.ts";
import { safeBoardId } from "./http.ts";

export interface AgentBatch {
  baseRevision: number;
  requestId: string;
  actor: string;
  edits: Edit[];
  preview: boolean;
}

export function batchObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an agent batch.");
  return value as Record<string, unknown>;
}

export function agentBatch(value: unknown, preview?: boolean): AgentBatch {
  const body = batchObject(value);
  if (Object.keys(body).some(key => !["baseRevision", "requestId", "actor", "edits"].includes(key) &&
      !(key === "preview" && preview === undefined))) {
    throw new Error("Unsupported agent batch field.");
  }
  const batch = readEditBatch(body);
  const { requestId, actor } = body;
  if (typeof requestId !== "string" || !safeBoardId.test(requestId)) throw new Error("Expected a stable requestId (1–128 letters, digits, _ or -).");
  if (typeof actor !== "string" || !actor.trim() || actor.length > 128 || /[\x00-\x1f\x7f]/.test(actor)) throw new Error("Expected an actor label up to 128 characters.");
  const mode = preview ?? body.preview;
  if (typeof mode !== "boolean") throw new Error("Set preview to true for a dry run or false to commit.");
  if (batch.edits.some(edit => edit.type === "reorderNodes")) throw new Error("Invalid edit. Layer ordering is not supported by the agent API.");
  return { ...batch, requestId, actor, preview: mode };
}
