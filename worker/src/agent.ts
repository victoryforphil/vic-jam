import type { Board, Edit } from "../../app/src/board/model.ts";
import { readGraph, type GraphV1 } from "../../app/src/board/graph-export.ts";
import { boardGrantPattern, digest } from "./auth.ts";
import { safeBoardId } from "./http.ts";
import type { BoardRoom } from "./room.ts";

export interface AgentBatch {
  baseRevision: number;
  requestId: string;
  actor: string;
  edits: Edit[];
  preview: boolean;
}

function batchObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an agent batch.");
  return value as Record<string, unknown>;
}

export function httpAgentBatch(value: unknown) {
  const { reviewToken, ...body } = batchObject(value);
  if (typeof reviewToken !== "string" || !boardGrantPattern.test(reviewToken)) {
    throw new Error("Supply an active independent reviewToken for the review link.");
  }
  return { batch: agentBatch(body), reviewToken };
}

export function agentBatch(value: unknown, preview?: boolean): AgentBatch {
  const body = batchObject(value);
  if (Object.keys(body).some(key => !["baseRevision", "requestId", "actor", "edits"].includes(key) &&
      !(key === "preview" && preview === undefined))) {
    throw new Error("Unsupported agent batch field.");
  }
  if (!Number.isSafeInteger(body.baseRevision) || (body.baseRevision as number) < 0) throw new Error("Expected a nonnegative baseRevision.");
  if (typeof body.requestId !== "string" || !safeBoardId.test(body.requestId)) throw new Error("Expected a stable requestId (1–128 letters, digits, _ or -).");
  if (typeof body.actor !== "string" || !body.actor.trim() || body.actor.length > 128 || /[\x00-\x1f\x7f]/.test(body.actor)) throw new Error("Expected an actor label up to 128 characters.");
  const mode = preview ?? body.preview;
  if (typeof mode !== "boolean") throw new Error("Set preview to true for a dry run or false to commit.");
  if (!Array.isArray(body.edits) || !body.edits.length || body.edits.length > 256) throw new Error("Expected 1–256 edits.");
  const fields: Record<string, string[]> = {
    create: ["node"], connect: ["edge"], move: ["id", "x", "y"], label: ["id", "label"],
    delete: ["id"], updateNode: ["id", "patch"], updateEdge: ["id", "patch"], title: ["title"],
  };
  for (const edit of body.edits) {
    const keys: string[] | false = edit && typeof edit === "object" && !Array.isArray(edit) && Object.hasOwn(fields, edit.type) && fields[edit.type];
    if (!keys || Object.keys(edit).some(key => key !== "type" && !keys.includes(key) &&
        !(edit.type === "delete" && key === "withContents")) ||
        keys.some(key => !(key in edit))) throw new Error("Invalid edit. Use the UI Edit contract; unknown fields are not ignored.");
    if (edit.type === "delete" && edit.withContents !== undefined && typeof edit.withContents !== "boolean") {
      throw new Error("delete.withContents must be a boolean; omit it or use false to keep section contents.");
    }
    if (edit.type === "updateNode" || edit.type === "updateEdge") {
      if (!edit.patch || typeof edit.patch !== "object" || Array.isArray(edit.patch) || "id" in edit.patch) {
        throw new Error("A patch must be an object and cannot replace an ID.");
      }
    }
  }
  return { ...body, preview: mode } as unknown as AgentBatch;
}

export async function submitAgentBatch(room: DurableObjectStub<BoardRoom>, grant: string, reviewToken: string, batch: AgentBatch) {
  const reviewGrant = await digest(reviewToken);
  const fingerprint = await digest(JSON.stringify({
    baseRevision: batch.baseRevision, requestId: batch.requestId, actor: batch.actor, edits: batch.edits, reviewGrant,
  }));
  return room.agent(grant, reviewGrant, batch, fingerprint);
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
