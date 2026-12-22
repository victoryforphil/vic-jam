import { agentBatch } from "../worker/src/agent-input.ts";
import { safeBoardId } from "../worker/src/http.ts";
import { CliError, isRecord, maxBatchBytes, readBatchFile } from "./io.mts";

const batchFields = ["baseRevision", "requestId", "actor", "edits"];

function serviceOrigin(value: string) {
  const origin = URL.parse(value);
  if (!origin || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value)) {
    throw new CliError(2, "Use a bare --origin, with no credentials, path, query or fragment.");
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && !loopback) throw new CliError(2, "Cloud requests require HTTPS.");
  return origin;
}

function boardGrant(env: NodeJS.ProcessEnv, key: string) {
  const value = env[key];
  if (value?.length !== 64 || /[^a-f0-9]/.test(value)) throw new CliError(4, `Inject a valid ${key}.`);
  return value;
}

function accessHeaders(origin: URL, env: NodeJS.ProcessEnv) {
  const headers = new Headers();
  const secrets: string[] = [];
  if (origin.protocol !== "https:") return { headers, secrets };

  if (env.VICJAM_ACCESS_ORIGIN !== origin.origin) {
    throw new CliError(4, "Set VICJAM_ACCESS_ORIGIN to the exact trusted HTTPS origin before injecting Access credentials.");
  }
  const { VICJAM_ACCESS_TOKEN: session, VICJAM_ACCESS_CLIENT_ID: id, VICJAM_ACCESS_CLIENT_SECRET: secret } = env;
  const valid = (value: string | undefined): value is string => !!value && !/[^a-zA-Z0-9._-]/.test(value);
  if (valid(session) && !id && !secret) {
    headers.set("Cf-Access-Token", session);
    secrets.push(session);
  } else if (!session && valid(id) && valid(secret)) {
    headers.set("CF-Access-Client-Id", id);
    headers.set("CF-Access-Client-Secret", secret);
    secrets.push(id, secret);
  } else {
    throw new CliError(4, "Inject VICJAM_ACCESS_TOKEN or both VICJAM_ACCESS_CLIENT_ID and VICJAM_ACCESS_CLIENT_SECRET (not both modes).");
  }
  return { headers, secrets };
}

async function request(url: URL, headers: Headers, body?: string) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: body === undefined ? "GET" : "POST", headers, body,
      redirect: "manual", signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new CliError(6, "Could not reach the board service. If committing, retry the identical batch and request ID.");
  }
  const { status } = response;
  if ((status >= 300 && status < 400) || status === 401 || status === 403) {
    throw new CliError(4, `Access denied or redirected (HTTP ${status}). Check site Access, board scope and the active review grant.`);
  }
  const json = response.headers.get("Content-Type")?.split(";")[0] === "application/json";
  if (status === 409) {
    const data: unknown = json ? await response.json().catch(() => null) : null;
    const revision = isRecord(data) && Number.isSafeInteger(data.revision) ? ` (current revision ${data.revision})` : "";
    throw new CliError(5, `Board conflict (HTTP 409)${revision}. Check the latest graph, request ID and required assets.`);
  }
  if ([400, 404, 413].includes(status)) {
    throw new CliError(2, `Board service rejected the request (HTTP ${status}). Check the edit batch, size or section ID.`);
  }
  if (!response.ok) throw new CliError(6, `Board service failed (HTTP ${status}). If committing, retry the identical batch and request ID.`);
  const data: unknown = json ? await response.json().catch(() => null) : null;
  if (!isRecord(data)) throw new CliError(6, "Expected a JSON board response. Check site Access or retry the same request ID.");
  return data;
}

export async function remoteJson(
  command: "graph" | "preview" | "commit", id: string, origin: string,
  options: { section?: string; batch?: string }, env = process.env,
) {
  if (!safeBoardId.test(id)) throw new CliError(2, "Expected a board ID, not a review URL.");
  const url = serviceOrigin(origin);
  url.pathname = `/api/boards/${id}/${command === "graph" ? "graph" : "agent"}`;
  const { headers, secrets } = accessHeaders(url, env);
  const grant = boardGrant(env, "VICJAM_BOARD_GRANT");
  headers.set("Authorization", "Bearer " + grant);
  headers.set("Accept", "application/json");
  secrets.push(grant);

  let body: string | undefined;
  let batch;
  if (command === "graph") {
    if (options.section !== undefined) url.searchParams.set("section", options.section);
  } else {
    if (!options.batch) throw new CliError(2, "Expected --batch.");
    const reviewToken = boardGrant(env, "VICJAM_REVIEW_GRANT");
    if (reviewToken === grant) throw new CliError(4, "The review grant must be independent of the owner grant.");
    secrets.push(reviewToken);
    batch = agentBatch(await readBatchFile(options.batch, batchFields), command === "preview");
    body = JSON.stringify({ ...batch, reviewToken });
    if (Buffer.byteLength(body) > maxBatchBytes) throw new CliError(2, "Request exceeds the API's 1 MiB batch limit.");
    headers.set("Content-Type", "application/json");
  }

  if (secrets.some(secret => url.href.includes(secret))) throw new CliError(2, "Never put credentials in the origin or IDs.");
  const data = await request(url, headers, body);
  const { graph, boardId, revision, requestId, actor, preview, createdIds, replayed } = data;
  if (!isRecord(graph) || graph.graphVersion !== 1 || graph.boardId !== id || !Number.isSafeInteger(graph.revision) ||
      (batch && (boardId !== id || revision !== graph.revision || requestId !== batch.requestId || actor !== batch.actor ||
        preview !== batch.preview || !Array.isArray(createdIds) || !createdIds.every(value => typeof value === "string") ||
        typeof replayed !== "boolean"))) {
    throw new CliError(6, "Unexpected board API response. If committing, retry the identical batch and request ID.");
  }
  // The server also returns a bearer review URL. Never serialize the full acknowledgment.
  const output = JSON.stringify(batch ? { boardId, revision, requestId, actor, preview, createdIds, replayed, graph } : { graph });
  if (secrets.some(secret => output.includes(secret))) throw new CliError(6, "Refusing to print a response containing a credential.");
  return output;
}
