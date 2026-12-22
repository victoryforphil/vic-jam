import { authorized } from "./auth.mjs";

const denied = () => new Response("Preview unavailable", { status: 404 });

export async function serve(request, env, send = fetch, authenticate = authorized) {
  const url = new URL(request.url);
  const number = /^jam-pr-([1-9]\d{0,8})\.victoryfor\.dev$/.exec(url.hostname)?.[1];
  if (url.protocol !== "https:" || !number || !["GET", "HEAD"].includes(request.method) ||
      !env.ORIGIN_CLIENT || !env.ORIGIN_SECRET || !await authenticate(request, env)) return denied();
  if (url.pathname !== "/" && !/^\/assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(url.pathname)) return denied();

  // Never forward the browser's query, credentials, cookies or custom headers.
  const origin = "https://pr-" + number + "-vic-jam-preview.victoryforphil.workers.dev";
  const response = await send(origin + url.pathname, {
    method: request.method, redirect: "manual", cache: "no-store",
    headers: { "CF-Access-Client-Id": env.ORIGIN_CLIENT, "CF-Access-Client-Secret": env.ORIGIN_SECRET },
  });
  if (response.status !== 200) return denied();
  return new Response(response.body, {
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    },
  });
}

export default { async fetch(request, env) {
  try { return await serve(request, env); } catch { return denied(); }
} };
