import { Server, type CallToolResult, type Tool } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { webBoardId } from "../../app/src/board/web-board-path.ts";
import { agentBatch, submitAgentBatch, submitSessionBatch } from "./agent.ts";
import { bearerGrant, boardGrantPattern, digest, siteIdentity, type AuthSettings } from "./auth.ts";
import { boardGuide } from "./board-guide.ts";
import { maxBytes, payload, safeBoardId } from "./http.ts";
import type { McpSession } from "./mcp-access.ts";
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

// A signed-in drawing has no grants: its own account turns access on in Vic Jam. It also gets the format guide.
const sessionTools: Tool[] = [
  { name: "board_guide", description: "Read how Vic Jam drawings work: the app, the graph format and the edit schema. Read it before the first edit.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  ...tools.map(tool => tool.name === "board_preview"
    ? { ...tool, description: "Dry-run a batch and return the proposed graph without saving. Requires MCP edit access to the drawing." }
    : tool.name === "board_commit"
      ? { ...tool, description: "Explicitly save a batch at its base revision. Requires MCP edit access. Commit the reviewed preview unchanged. Retry the exact same batch after a lost response." }
      : tool),
];

const productionOrigin = "https://jam.victoryfor.dev";
const deleted = "This board was deleted by its creator. Stop sending edits and ask the owner for a current board.";
const unavailable = "Board service unavailable. Retry shortly with the same request ID for an uncertain commit.";
const denied = "Board access denied. Check the configured board and grant; preview and commit require the owner and an active independent viewer grant.";
const sessionDenied = "No signed-in drawing is available here. Use the ID or link of a cloud drawing that opens at /b/. Private boards need their own grant.";
const sessionRefusals = {
  MCP_ACCESS_REQUIRED: "MCP access to this drawing is off or has expired. Open the drawing in Vic Jam with the same account and turn on MCP access.",
  EDIT_ACCESS_REQUIRED: "MCP access to this drawing is read only. Open the drawing in Vic Jam with the same account and allow editing before preview or commit.",
};
const reviewLink = /#view=[A-Za-z0-9_-]{1,128}\.[a-f0-9]{64}(?:&at=[^\s#]*)?/g;

const unknownTool = toolError("UNKNOWN_TOOL", "Run tools/list and use a listed tool name.");

function toolError(code: string, message: string, revision?: number): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }],
    structuredContent: { code, message, ...(revision !== undefined && { revision }) } };
}

type Grants = { grant: string; review: string };

function createServer(room: DurableObjectStub<BoardRoom>, access: Grants | McpSession, redact: (value: string) => string) {
  const session = "agent" in access;
  const refused = (result: object) => "code" in result && typeof result.code === "string" && Object.hasOwn(sessionRefusals, result.code)
    ? toolError(result.code, sessionRefusals[result.code as keyof typeof sessionRefusals])
    : toolError("BOARD_ACCESS_DENIED", session ? sessionDenied : denied);
  const server = new Server({ name: "vic-jam", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", () => ({ tools: session ? sessionTools : tools }));
  server.setRequestHandler("tools/call", async ({ params: { name, arguments: args = {} } }) => {
    try {
      switch (name) {
        case "board_guide":
          if (!session) return unknownTool;
          return Object.keys(args).length ? toolError("INVALID_ARGUMENTS", "board_guide takes no arguments.")
            : { content: [{ type: "text", text: boardGuide }] };
        case "board_graph": {
          if (Object.keys(args).some(key => key !== "sectionId") ||
              (args.sectionId !== undefined && (typeof args.sectionId !== "string" || !args.sectionId.trim()))) {
            return toolError("INVALID_ARGUMENTS", "Omit sectionId or supply a section ID from the board graph.");
          }
          const result = await room.graph(session ? access : access.grant, args.sectionId);
          if ("graph" in result) return success({ graph: result.graph });
          if (result.status === 410) return toolError("BOARD_DELETED", deleted);
          return result.status === 404
            ? toolError("SECTION_NOT_FOUND", "Read the full graph and select a current section ID.")
            : refused(result);
        }
        case "board_preview":
        case "board_commit": {
          if (!session && !boardGrantPattern.test(access.review)) return toolError("REVIEW_GRANT_REQUIRED", "Configure an active independent viewer grant in X-Vic-Jam-Review-Grant.");
          let batch;
          try {
            batch = agentBatch(args, name === "board_preview");
          } catch {
            return toolError("INVALID_ARGUMENTS", "Send baseRevision, requestId, actor and 1–256 supported UI edits. Do not include credentials or a preview flag.");
          }
          const result = session ? await submitSessionBatch(room, access, batch)
            : await submitAgentBatch(room, access.grant, access.review, batch);
          if ("error" in result) {
            // Domain errors may include user-controlled IDs and property names. Never forward them.
            if (result.status === 410) return toolError("BOARD_DELETED", deleted);
            if (result.status === 403) return refused(result);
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
          return unknownTool;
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
  if ((!loopback && url.origin !== productionOrigin) || (origin !== null && origin !== url.origin)) {
    return fail(403, "ORIGIN_DENIED", "Use the configured Vic Jam host without a cross-origin browser request.");
  }
  if (url.search) return fail(400, "INVALID_URL", "Use /mcp without query parameters.");
  try {
    const identity = await siteIdentity(request, env);
    if (!identity) return fail(403, "ACCESS_REQUIRED", "Authenticate with the existing Cloudflare Access application.");
    const token = bearerGrant(request), agent = request.headers.get("X-Vic-Jam-Agent");
    const board = request.headers.get("X-Vic-Jam-Board-ID") ?? "";
    const review = request.headers.get("X-Vic-Jam-Review-Grant") ?? "";
    let room: DurableObjectStub<BoardRoom>, access: Grants | McpSession;
    // Any Authorization header means a private board grant. A bad one never falls back to the account's own access.
    if (agent !== null && !request.headers.has("Authorization")) {
      if (!webBoardId.test(agent)) return fail(400, "AGENT_ID_REQUIRED", "Send one random UUIDv4 per agent session in X-Vic-Jam-Agent.");
      const link = productionOrigin + "/b/", id = board.startsWith(link) ? board.slice(link.length) : board;
      if (!webBoardId.test(id)) return fail(400, "BOARD_ID_REQUIRED", `Set X-Vic-Jam-Board-ID to the drawing's UUID or its exact ${link}<UUID> link.`);
      room = env.BOARDS.getByName(id);
      access = { identity: await digest(identity), agent };
      const consent = await room.mcpAccess(access.identity);
      if (consent.status === 410) return fail(410, "BOARD_DELETED", deleted);
      if (consent.status !== 200) return fail(403, "BOARD_ACCESS_DENIED", sessionDenied);
      if (consent.scope === "off") return fail(403, "MCP_ACCESS_REQUIRED", sessionRefusals.MCP_ACCESS_REQUIRED);
    } else {
      if (!token) return fail(401, "BOARD_GRANT_REQUIRED", "Configure a board grant in Authorization: Bearer.");
      if (!safeBoardId.test(board)) return fail(400, "BOARD_ID_REQUIRED", "Configure one board ID in X-Vic-Jam-Board-ID.");
      const grant = await digest(token);
      room = env.BOARDS.getByName(board);
      access = { grant, review };
      if (await room.isDeleted()) return fail(410, "BOARD_DELETED", deleted);
      if (!(await room.canReadGraph(grant))) return fail(403, "BOARD_ACCESS_DENIED", denied);
    }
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

    const secrets = [token, boardGrantPattern.test(review) ? review : "",
      request.headers.get("Cf-Access-Jwt-Assertion"), request.headers.get("Cf-Access-Token"), request.headers.get("Cf-Access-Client-Secret"),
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
    const handler = createMcpHandler(() => createServer(room, access, redact), {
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
