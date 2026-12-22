import { authorized } from "./auth.mjs";

const router = "vic-jam-review-router";
const marker = "Managed by Vic Jam preview control";
const blocked = () => new Response("Invalid preview operation", { status: 403 });

class OperationError extends Error {}

async function cloudflare(env, path, method = "GET", body) {
  const response = await fetch("https://api.cloudflare.com/client/v4/zones/" + env.ZONE_ID + "/" + path, {
    method, redirect: "manual",
    headers: { Authorization: "Bearer " + env.ZONE_TOKEN, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success || result.result_info?.total_pages > 1) {
    const operation = path.startsWith("dns_records") ? "DNS" : "route";
    throw new OperationError(operation + " " + method + " failed (" + response.status + ", " +
      (result?.errors?.[0]?.code ?? "no code") + ")");
  }
  return result.result;
}

export async function manage(request, env, api = cloudflare, authenticate = authorized) {
  const url = new URL(request.url);
  const number = /^\/pr-([1-9]\d{0,8})$/.exec(url.pathname)?.[1];
  if (url.origin !== "https://jam-control.victoryfor.dev" || url.search || !number ||
      !["PUT", "DELETE"].includes(request.method) || !env.CONTROL_CLIENT || !env.ZONE_TOKEN ||
      !env.ZONE_ID || !await authenticate(request, env)) return blocked();

  const name = "jam-pr-" + number + ".victoryfor.dev";
  const pattern = name + "/*";
  const [records, routes] = await Promise.all([
    api(env, "dns_records?name=" + name), api(env, "workers/routes"),
  ]);
  const matches = routes.filter(route => route.pattern === pattern);
  const record = records[0];
  const route = matches[0];
  if (records.length > 1 || matches.length > 1 ||
      (record && (record.name !== name || record.type !== "AAAA" || record.content !== "100::" ||
        !record.proxied || record.comment !== marker)) ||
      (route && route.script !== router)) return new Response("Hostname conflict", { status: 409 });

  // A route is installed before DNS and removed last. Partial operations are safe to retry.
  if (request.method === "PUT") {
    if (!route) await api(env, "workers/routes", "POST", { pattern, script: router });
    if (!record) await api(env, "dns_records", "POST", {
      type: "AAAA", name, content: "100::", proxied: true, ttl: 1, comment: marker,
    });
  } else {
    if (record) await api(env, "dns_records/" + record.id, "DELETE");
    if (route) await api(env, "workers/routes/" + route.id, "DELETE");
  }
  return new Response(null, { status: 204 });
}

export default { async fetch(request, env) {
  try { return await manage(request, env); }
  catch (e) { return new Response(e instanceof OperationError ? e.message : "Preview routing unavailable", { status: 502 }); }
} };
