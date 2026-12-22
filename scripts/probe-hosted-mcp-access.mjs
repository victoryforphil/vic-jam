import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";

const site = "https://jam.victoryfor.dev/";
const protocolVersion = "2025-11-25";
const workerCodes = new Set(["ACCESS_REQUIRED", "BOARD_ACCESS_DENIED", "BOARD_GRANT_REQUIRED",
  "BOARD_ID_REQUIRED", "ORIGIN_DENIED", "MCP_REQUEST_REJECTED", "SERVICE_UNAVAILABLE"]);
const mediaTypes = new Set(["application/json", "text/plain", "text/html", "text/event-stream"]);

async function summarize(response, rpc) {
  const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const type = mediaTypes.has(mediaType) ? mediaType : mediaType ? "other" : "none";
  let category = "none";
  if (response.status >= 300 && response.status < 400) {
    category = "REDIRECT_REFUSED";
  } else if (rpc && response.ok) {
    category = "UNEXPECTED_MCP_SUCCESS";
  } else if (!response.ok) {
    category = "UNCLASSIFIED_HTTP_ERROR";
    if (rpc && type === "application/json") {
      const data = await response.json().catch(() => null);
      if (workerCodes.has(data?.code)) category = data.code;
    }
  }
  if (response.body && !response.bodyUsed) await response.body.cancel();
  return { status: response.status, type, category };
}

async function probe(cloudflared) {
  // A fresh board ID that was never published; neither fake grant is provisioned.
  const board = {
    "X-Vic-Jam-Board-ID": `access-probe-${randomUUID()}`,
    Authorization: `Bearer ${"0".repeat(64)}`,
    "X-Vic-Jam-Review-Grant": "1".repeat(64),
  };
  const checks = [
    ["root", site],
    ["initialize", `${site}mcp`, { jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion, capabilities: {}, clientInfo: { name: "vic-jam-access-probe", version: "1.0.0" },
    } }],
    ["tools/list", `${site}mcp`, { jsonrpc: "2.0", id: 2, method: "tools/list" }],
  ];

  async function sample(label, token) {
    const categories = [];
    for (const [name, url, rpc] of checks) {
      let summary;
      try {
        const headers = token ? { "Cf-Access-Token": token } : {};
        if (rpc) Object.assign(headers, board, {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": protocolVersion,
        });
        const response = await fetch(url, {
          headers, method: rpc ? "POST" : "GET", body: rpc && JSON.stringify(rpc),
          redirect: "manual", signal: AbortSignal.timeout(8000),
        });
        summary = await summarize(response, rpc);
        console.log(`${label} ${name}: ${summary.status} ${summary.type} ${summary.category}`);
      } catch {
        console.log(`${label} ${name}: - - REQUEST_FAILED`);
      }
      categories.push(summary?.category);
      if (summary?.category === "UNEXPECTED_MCP_SUCCESS") break;
    }
    return categories;
  }

  const anonymous = await sample("anonymous");
  if (anonymous.includes("UNEXPECTED_MCP_SUCCESS")) return 1;

  // This version's `access token` reads the cache without login but can delete
  // a stale entry. Mount the filesystem read-only to preserve the original.
  const cached = spawnSync("bwrap", ["--ro-bind", "/", "/", "--", cloudflared,
    "access", "token", "--app", site], {
    stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", timeout: 20_000, maxBuffer: 16_384,
  });
  const token = cached.stdout?.trim();
  if (cached.status !== 0 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token ?? "")) {
    console.log("cached-session: unavailable (authenticated requests skipped; no login attempted)");
    return 1;
  }
  const authenticated = await sample("cached-session", token);
  const deniedBeforeBoard = new Set(["REDIRECT_REFUSED", "ACCESS_REQUIRED"]);
  return anonymous.slice(1).every(code => deniedBeforeBoard.has(code)) &&
    authenticated.length === checks.length && authenticated.slice(1).every(code => code === "BOARD_ACCESS_DENIED") ? 0 : 1;
}

const cloudflared = process.argv[2];
const runtimeFlags = /^(https?_proxy|all_proxy|no_proxy|node_use_env_proxy|node_options|node_debug(_native)?|godebug|sslkeylogfile)$/i;
if (!cloudflared || !isAbsolute(cloudflared) || process.argv.length !== 3 || process.platform !== "linux") {
  console.error("Usage (Linux): node scripts/probe-hosted-mcp-access.mjs /absolute/path/to/cloudflared");
  process.exitCode = 2;
} else if (process.execArgv.length || Object.keys(process.env).some(key => runtimeFlags.test(key) && process.env[key])) {
  console.error("Probe not run: proxy or runtime options present. Ask the environment owner for an approved probe environment.");
  process.exitCode = 2;
} else {
  console.log("Runtime: no proxy or debug options detected in the process environment");
  process.exitCode = await probe(cloudflared);
}
