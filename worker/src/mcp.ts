import { Server, type CallToolResult, type Tool } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { agentBatch, submitAgentBatch } from "./agent.ts";
import { bearerGrant, boardGrantPattern, digest, hasSiteAccess, type AuthSettings } from "./auth.ts";
import { maxBytes, payload, safeBoardId } from "./http.ts";
import type { BoardRoom } from "./room.ts";

const batchSchema = {
  type: "object",
  properties: {
    baseRevision: { type: "integer", minimum: 0, description: "Revision from the latest graph." },
    requestId: { type: "string", pattern: safeBoardId.source, description: "Stable ID retained across preview, commit and retries." },
    actor: { type: "string", minLength: 1, maxLength: 128, description: "Owner-declared attribution, not an authenticated identity." },
    edits: { type: "array", minItems: 1, maxItems: 256, items: { type: "object", properties: {
      type: { enum: ["create", "connect", "move", "label", "delete", "updateNode", "updateEdge", "title"] },
    }, required: ["type"] }, description: "UI Edit objects: create {node}, connect {edge}, move {id,x,y}, label {id,label}, delete {id,withContents?}, updateNode/updateEdge {id,patch}, title {title}. Assign stable IDs before preview." },
  },
  required: ["baseRevision", "requestId", "actor", "edits"],
  additionalProperties: false,
} satisfies Tool["inputSchema"];

const tools: Tool[] = [
  { name: "board_graph", description: "Read graph v1 of the configured board, optionally projected to a section. A section does not narrow access.",
    inputSchema: { type: "object", properties: { sectionId: { type: "string" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "board_preview", description: "Dry-run an owner batch and return the proposed graph without saving. Requires an independent active viewer grant.",
    inputSchema: batchSchema, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "board_commit", description: "Explicitly save an owner batch at its base revision. Commit the reviewed preview unchanged. Retry the exact same batch after a lost response.",
    inputSchema: batchSchema, annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false } },
];

const deleted = "This board was deleted by its creator. Stop sending edits and ask the owner for a current board.";
const unavailable = "Board service unavailable. Retry shortly with the same request ID for an uncertain commit.";
const denied = "Board access denied. Check the configured board and grant; preview and commit require the owner and an active independent viewer grant.";
const reviewLink = /#view=[A-Za-z0-9_-]{1,128}\.[a-f0-9]{64}(?:&at=[^\s#]*)?/g;

function toolError(code: string, message: string, revision?: number): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }],
    structuredContent: { code, message, ...(revision !== undefined && { revision }) } };
}

function createServer(room: DurableObjectStub<BoardRoom>, grant: string, review: string, redact: (value: string) => string) {
  const server = new Server({ name: "vic-jam", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", () => ({ tools }));
  server.setRequestHandler("tools/call", async ({ params: { name, arguments: args = {} } }) => {
    try {
      switch (name) {
        case "board_graph": {
          if (Object.keys(args).some(key => key !== "sectionId") ||
              (args.sectionId !== undefined && (typeof args.sectionId !== "string" || !args.sectionId.trim()))) {
            return toolError("INVALID_ARGUMENTS", "Omit sectionId or supply a section ID from the board graph.");
          }
          const result = await room.graph(grant, args.sectionId);
          if ("graph" in result) return success({ graph: result.graph });
          if (result.status === 410) return toolError("BOARD_DELETED", deleted);
          return result.status === 404
            ? toolError("SECTION_NOT_FOUND", "Read the full graph and select a current section ID.")
            : toolError("BOARD_ACCESS_DENIED", denied);
        }
        case "board_preview":
        case "board_commit": {
          if (!boardGrantPattern.test(review)) return toolError("REVIEW_GRANT_REQUIRED", "Configure an active independent viewer grant in X-Vic-Jam-Review-Grant.");
          let batch;
          try {
            batch = agentBatch(args, name === "board_preview");
          } catch {
            return toolError("INVALID_ARGUMENTS", "Send baseRevision, requestId, actor and 1–256 supported UI edits. Do not include credentials or a preview flag.");
          }
          const result = await submitAgentBatch(room, grant, review, batch);
          if ("error" in result) {
            // Domain errors may include user-controlled IDs and property names. Never forward them.
            if (result.status === 410) return toolError("BOARD_DELETED", deleted);
            if (result.status === 403) return toolError("BOARD_ACCESS_DENIED", denied);
            if (result.status === 409 && "revision" in result && result.revision !== undefined) {
              return toolError("STALE_REVISION", "Read the latest graph, reconcile changes and preview a new request.", result.revision);
            }
            if (result.status === 409) return toolError("CONFLICT", "Keep retries identical, use a fresh ID for a new batch, and upload any missing images before committing.");
            if (result.status === 413) return toolError("BOARD_TOO_LARGE", "Reduce the board below 1 MiB before committing.");
            return toolError("INVALID_EDITS", "Check edit fields, IDs, section parents and endpoints against the current board graph.");
          }
          const { status: _status, ...receipt } = result;
          return success(receipt);
        }
        default:
          return toolError("UNKNOWN_TOOL", "Run tools/list and use a listed tool name.");
      }
    } catch {
      return toolError("SERVICE_UNAVAILABLE", unavailable);
    }
  });
  return server;

  function success(result: Record<string, unknown>): CallToolResult {
    const text = JSON.stringify(result, (_key, value) => typeof value === "string" ? redact(value) : value);
    return { content: [{ type: "text", text }], structuredContent: JSON.parse(text) };
  }
}

export async function handleMcp(request: Request, env: Env & AuthSettings, url: URL) {
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const fail = (status: number, code: string, message: string) => Response.json({ code, message }, { status, headers });
  const origin = request.headers.get("Origin");
  const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((!loopback && url.origin !== "https://jam.victoryfor.dev") || (origin !== null && origin !== url.origin)) {
    return fail(403, "ORIGIN_DENIED", "Use the configured Vic Jam host without a cross-origin browser request.");
  }
  if (url.search) return fail(400, "INVALID_URL", "Use /mcp without query parameters.");
  try {
    if (!(await hasSiteAccess(request, env))) return fail(403, "ACCESS_REQUIRED", "Authenticate with the existing Cloudflare Access application.");
    const token = bearerGrant(request);
    if (!token) return fail(401, "BOARD_GRANT_REQUIRED", "Configure a board grant in Authorization: Bearer.");
    const boardId = request.headers.get("X-Vic-Jam-Board-ID") ?? "";
    if (!safeBoardId.test(boardId)) return fail(400, "BOARD_ID_REQUIRED", "Configure one board ID in X-Vic-Jam-Board-ID.");
    const grant = await digest(token);
    const room = env.BOARDS.getByName(boardId);
    if (await room.isDeleted()) return fail(410, "BOARD_DELETED", deleted);
    if (!(await room.canReadGraph(grant))) return fail(403, "BOARD_ACCESS_DENIED", denied);
    if (request.method !== "POST") {
      headers.set("Allow", "POST");
      return fail(405, "METHOD_NOT_ALLOWED", "Use stateless Streamable HTTP POST requests.");
    }
    if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
      return fail(415, "JSON_REQUIRED", "Send an application/json MCP request.");
    }
    const bytes = await payload(request, maxBytes);
    if (!bytes) return fail(413, "REQUEST_TOO_LARGE", "Send an MCP request up to 1 MiB.");
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return fail(400, "INVALID_JSON", "Send a valid MCP JSON request.");
    }

    const review = request.headers.get("X-Vic-Jam-Review-Grant") ?? "";
    const secrets = [token, boardGrantPattern.test(review) ? review : "",
      request.headers.get("Cf-Access-Jwt-Assertion"), request.headers.get("Cf-Access-Client-Secret"),
      /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get("Cookie") ?? "")?.[1],
    ].filter((value): value is string => !!value);
    const redact = (value: string) => secrets.reduce((text, secret) => text.replaceAll(secret, "[redacted]"),
      value.replace(reviewLink, "[private review link removed]"));
    const body = JSON.stringify(parsedBody);
    if (redact(body) !== body) return fail(400, "PRIVATE_DATA_IN_BODY", "Keep credentials and private review links in trusted client configuration, not MCP payloads.");

    // Hand only protocol headers to the SDK. Credentials stay in the request-local board adapter.
    const protocolHeaders = new Headers();
    for (const key of ["Accept", "Content-Type", "Host", "Origin", "MCP-Protocol-Version", "Mcp-Method", "Mcp-Name"]) {
      const value = request.headers.get(key);
      if (value !== null) protocolHeaders.set(key, value);
    }
    const handler = createMcpHandler(() => createServer(room, grant, review, redact), {
      corsOptions: false, allowedHostnames: [url.hostname], allowedOriginHostnames: [url.hostname], responseMode: "json",
    });
    const protocolRequest = new Request(url, { method: "POST", headers: protocolHeaders, signal: request.signal });
    const response = await handler.fetch(protocolRequest, { parsedBody });
    if (response.status >= 500) return fail(503, "SERVICE_UNAVAILABLE", unavailable);
    if (response.status >= 400) return fail(response.status, "MCP_REQUEST_REJECTED", "Check the Streamable HTTP request, protocol version and required headers.");
    for (const [key, value] of headers) response.headers.set(key, value);
    return response;
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE", unavailable);
  }
}
