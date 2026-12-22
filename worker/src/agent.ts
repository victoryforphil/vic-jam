import { readEditBatch } from "../../app/src/board/edit-input.ts";
import type { Board, Edit } from "../../app/src/board/model.ts";
import { readGraph, type GraphV1 } from "../../app/src/board/graph-export.ts";

export interface AgentBatch {
  baseRevision: number;
  requestId: string;
  actor: string;
  edits: Edit[];
  preview: boolean;
  reviewToken: string;
}

export function agentBatch(value: unknown): AgentBatch {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an agent batch.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !["baseRevision", "requestId", "actor", "edits", "preview", "reviewToken"].includes(key))) {
    throw new Error("Unsupported agent batch field.");
  }
  const batch = readEditBatch(body);
  const { requestId, actor, preview, reviewToken } = body;
  if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) throw new Error("Expected a stable requestId (1–128 letters, digits, _ or -).");
  if (typeof actor !== "string" || !actor.trim() || actor.length > 128 || /[\x00-\x1f\x7f]/.test(actor)) throw new Error("Expected an actor label up to 128 characters.");
  if (typeof preview !== "boolean") throw new Error("Set preview to true for a dry run or false to commit.");
  if (typeof reviewToken !== "string" || !/^[a-f0-9]{64}$/.test(reviewToken)) throw new Error("Supply an active independent reviewToken for the review link.");
  if (batch.edits.some(edit => edit.type === "reorderNodes")) throw new Error("Invalid edit. Layer ordering is not supported by the agent API.");
  return { ...batch, requestId, actor, preview, reviewToken };
}

export interface AgentAcknowledgment {
  boardId: string;
  revision: number;
  requestId: string;
  actor: string;
  preview: boolean;
  createdIds: string[];
  graph: GraphV1;
}

export function agentResult(board: Board, batch: AgentBatch): AgentAcknowledgment {
  const ids = batch.edits.flatMap(edit => edit.type === "create" ? [edit.node.id] : edit.type === "connect" ? [edit.edge.id] : []);
  return { boardId: board.id, revision: board.revision, requestId: batch.requestId, actor: batch.actor,
    preview: batch.preview, createdIds: ids, graph: readGraph(board) };
}
