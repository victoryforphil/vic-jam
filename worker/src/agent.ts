import type { Board } from "../../app/src/board/model.ts";
import { readGraph, type GraphV1 } from "../../app/src/board/graph-export.ts";
import { agentBatch, batchObject, type AgentBatch } from "./agent-input.ts";
import { boardGrantPattern, digest } from "./auth.ts";
import type { McpSession } from "./mcp-access.ts";
import type { BoardRoom } from "./room.ts";

export { agentBatch, type AgentBatch } from "./agent-input.ts";

export function httpAgentBatch(value: unknown) {
  const { reviewToken, ...body } = batchObject(value);
  if (typeof reviewToken !== "string" || !boardGrantPattern.test(reviewToken)) {
    throw new Error("Supply an active independent reviewToken for the review link.");
  }
  return { batch: agentBatch(body), reviewToken };
}

export async function submitAgentBatch(room: DurableObjectStub<BoardRoom>, grant: string, reviewToken: string, batch: AgentBatch) {
  const reviewGrant = await digest(reviewToken);
  const fingerprint = await digest(JSON.stringify({
    baseRevision: batch.baseRevision, requestId: batch.requestId, actor: batch.actor, edits: batch.edits, reviewGrant,
  }));
  return room.agent(grant, reviewGrant, batch, fingerprint);
}

/** The same batch from a signed-in MCP session. The account is in the fingerprint, so nobody else can replay its receipt. */
export async function submitSessionBatch(room: DurableObjectStub<BoardRoom>, session: McpSession, batch: AgentBatch) {
  const fingerprint = await digest(JSON.stringify({
    baseRevision: batch.baseRevision, requestId: batch.requestId, actor: batch.actor, edits: batch.edits, account: session.identity,
  }));
  return room.agent(session, undefined, batch, fingerprint);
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
