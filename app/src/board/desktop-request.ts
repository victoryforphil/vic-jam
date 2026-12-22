import { maxImageBytes } from "./image-data.ts";

export const mainOrigin = "https://jam.victoryfor.dev";
export const localOrigin = "http://127.0.0.1:8757";

export async function verifyDesktopSession(signal: AbortSignal) {
  const response = await fetch("/api/desktop-session", {
    credentials: "same-origin", redirect: "error", cache: "no-store", signal,
  });
  if (response.status !== 204) throw new Error("Desktop sign-in required.");
  signal.throwIfAborted();
}

// A paired process may use only the explicitly allowed API routes, never a general browser proxy.
export async function desktopRequest(message: string, session: AbortSignal): Promise<string> {
  const { method, path, token, body } = JSON.parse(message);
  const notion = method === "POST" && /^\/api\/notion\/(read|link|session)$/.test(path) &&
    typeof body === "string" && body.length <= 4096 && token === undefined;
  const upload = typeof path === "string" && /^\/api\/boards\/[\w-]{1,128}\/images\/[a-f0-9]{64}$/.test(path);
  const valid = upload
    ? method === "PUT" && typeof body === "string" && body.length <= 4 * Math.ceil(maxImageBytes / 3)
    : typeof path === "string" && /^\/api\/boards\/[\w-]{1,128}(\/viewer)?$/.test(path) &&
      ["GET", "PUT", path.endsWith("/viewer") ? "DELETE" : "POST"].includes(method);
  if (!notion && (!valid || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      (body !== undefined && typeof body !== "string"))) throw new Error("Invalid desktop request.");
  const signal = AbortSignal.any([session, AbortSignal.timeout(15_000)]);
  signal.throwIfAborted();
  await verifyDesktopSession(signal);
  const response = await fetch(path, {
    method, body: upload ? Uint8Array.from(atob(body), c => c.charCodeAt(0)) : body, credentials: "same-origin", redirect: "error", cache: "no-store",
    signal,
    headers: { ...(!notion && { Authorization: "Bearer " + token }), "Content-Type": upload ? "image/png" : "application/json" },
  });
  if (!response.headers.get("Content-Type")?.startsWith("application/json")) throw new Error("Session expired.");
  return JSON.stringify({ status: response.status, body: await response.text() });
}
