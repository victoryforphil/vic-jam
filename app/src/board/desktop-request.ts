import { accountHeader, accountPattern } from "./account.ts";
import { maxCommentBytes } from "./comments.ts";
import { maxImageBytes } from "./image-data.ts";
import { maxBeatBytes } from "./presence.ts";

export const mainOrigin = "https://jam.victoryfor.dev";
export const localOrigin = "http://127.0.0.1:8757";

/** Confirms the browser is signed in and says, opaquely, as whom. */
export async function verifyDesktopSession(signal: AbortSignal, pinned?: string) {
  const response = await fetch("/api/desktop-session", {
    credentials: "same-origin", redirect: "error", cache: "no-store", signal,
  });
  if (response.status !== 204) throw new Error("Desktop sign-in required.");
  signal.throwIfAborted();
  const account = response.headers.get(accountHeader) ?? undefined;
  if (pinned && account !== pinned) throw new Error("Signed in as another account.");
  return account;
}

const board = "/api/boards/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
const entry = board.replace("boards", "library/entries");
const base64Length = 4 * Math.ceil(maxImageBytes / 3);
const kilobyte = 1024;

// My documents for the signed-in person. Everything a paired desktop may do as them is on this list: there is no
// permanent deletion, and no route that takes a grant, an address or a header from the desktop.
const cloudRoutes: { method: string; path: RegExp; body?: number }[] = [
  { method: "GET", path: new RegExp(`^${board}/edit$`) },
  { method: "POST", path: new RegExp(`^${board}/edit$`), body: 16 * kilobyte },
  { method: "PUT", path: new RegExp(`^${board}/edit$`), body: 1024 * kilobyte },
  { method: "POST", path: new RegExp(`^${board}/presence$`), body: maxBeatBytes },
  { method: "POST", path: new RegExp(`^${board}/comments$`), body: maxCommentBytes },
  // Only the Agents pane in Settings sends these, and only a person's click there changes access.
  { method: "GET", path: new RegExp(`^${board}/mcp-access$`) },
  { method: "POST", path: new RegExp(`^${board}/mcp-access$`), body: 64 },
  { method: "GET", path: new RegExp(`^${board}/edit/images/[a-f0-9]{64}$`) },
  { method: "PUT", path: new RegExp(`^${board}/edit/images/[a-f0-9]{64}$`), body: base64Length },
  { method: "GET", path: /^\/api\/library\?sort=(opened|edited|title)&q=([\w*.+-]|%[0-9A-F]{2}){0,1200}&offset=\d{1,6}$/ },
  { method: "POST", path: /^\/api\/library\/(entries|refresh)$/, body: 16 * kilobyte },
  { method: "DELETE", path: new RegExp(`^${entry}$`) },
  { method: "POST", path: new RegExp(`^${entry}/restore$`), body: 16 * kilobyte },
  { method: "PUT", path: new RegExp(`^${entry}/title$`), body: 16 * kilobyte },
];

const decodeBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

type Reply = { status: number; body: string; type?: string };

// The Worker checks the account on the request itself, so autosave, presence and comments cost one request each.
async function cloudRequest(method: string, path: string, body: string | undefined, account: string, session: AbortSignal): Promise<Reply> {
  const image = path.includes("/images/");
  let response: Response, data: ArrayBuffer;
  try {
    response = await fetch(path, {
      method, body: image && body !== undefined ? decodeBase64(body) : body,
      credentials: "same-origin", cache: "no-store",
      // An Access sign-in redirect must be told apart from a network failure, and is never followed.
      redirect: "manual",
      signal: AbortSignal.any([session, AbortSignal.timeout(image ? 30_000 : 15_000)]),
      headers: { [accountHeader]: account, ...(body !== undefined && { "Content-Type": image ? "image/png" : "application/json" }) },
    });
    data = await response.arrayBuffer();
  } catch {
    session.throwIfAborted();
    // The network failed, not the sign-in. The desktop keeps its edits and tries again on this session.
    return { status: 0, body: "" };
  }
  session.throwIfAborted();
  if (response.type === "opaqueredirect" || response.status === 401) throw new Error("Session expired.");
  const type = response.headers.get("Content-Type")?.split(";")[0].trim() ?? "";
  if (response.status === 204) return { status: 204, body: "" };
  if (type === "application/json") return { status: response.status, body: new TextDecoder().decode(data), type };
  if (response.ok && method === "GET" && image && type === "image/png" && data.byteLength <= maxImageBytes) {
    return { status: response.status, body: encodeBase64(new Uint8Array(data)), type };
  }
  // A gateway error page says nothing about the session. Any other page is a sign-in page.
  if (response.status >= 500) return { status: response.status, body: "" };
  throw new Error("Session expired.");
}

// Review links and Notion, exactly as Share has always used them.
async function shareRequest(method: string, path: string, token: unknown, body: string | undefined, session: AbortSignal, account?: string): Promise<Reply> {
  const notion = method === "POST" && /^\/api\/notion\/(read|link|session)$/.test(path) &&
    typeof body === "string" && body.length <= 4096 && token === undefined;
  const upload = typeof path === "string" && /^\/api\/boards\/[\w-]{1,128}\/images\/[a-f0-9]{64}$/.test(path);
  const valid = upload
    ? method === "PUT" && typeof body === "string" && body.length <= base64Length
    : typeof path === "string" && /^\/api\/boards\/[\w-]{1,128}(\/viewer)?$/.test(path) &&
      ["GET", "PUT", path.endsWith("/viewer") ? "DELETE" : "POST"].includes(method);
  if (!notion && (!valid || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      (body !== undefined && typeof body !== "string"))) throw new Error("Invalid desktop request.");
  const signal = AbortSignal.any([session, AbortSignal.timeout(15_000)]);
  signal.throwIfAborted();
  await verifyDesktopSession(signal, account);
  const response = await fetch(path, {
    method, body: upload ? decodeBase64(body!) : body, credentials: "same-origin", redirect: "error", cache: "no-store",
    signal,
    headers: { ...(!notion && { Authorization: "Bearer " + token }), "Content-Type": upload ? "image/png" : "application/json" },
  });
  if (!response.headers.get("Content-Type")?.startsWith("application/json")) throw new Error("Session expired.");
  return { status: response.status, body: await response.text() };
}

/**
 * A paired process may use only the explicitly allowed API routes, never a general browser proxy. `account` is who the
 * browser was signed in as at pairing. Throwing ends the session; a reply, even a failed one, keeps it.
 */
export async function desktopRequest(message: string, session: AbortSignal, account?: string): Promise<string> {
  const { id, method, path, token, body } = JSON.parse(message);
  session.throwIfAborted();
  let reply: Reply;
  if (method === "GET" && path === "/api/desktop-session" && token === undefined && body === undefined) {
    const current = await verifyDesktopSession(AbortSignal.any([session, AbortSignal.timeout(15_000)]), account);
    reply = { status: 200, body: JSON.stringify({ account: current }), type: "application/json" };
  } else {
    const route = typeof path === "string" && token === undefined ? cloudRoutes.find(item => item.method === method && item.path.test(path)) : undefined;
    if (route) {
      const fits = route.body === undefined ? body === undefined : typeof body === "string" && body.length <= route.body;
      if (!fits || !account || !accountPattern.test(account)) throw new Error("Invalid desktop request.");
      reply = await cloudRequest(method, path, body, account, session);
    } else reply = await shareRequest(method, path, token, body, session, account);
  }
  // Apps from before request IDs match replies by order and expect none.
  return JSON.stringify({ ...(Number.isSafeInteger(id) && { id }), ...reply });
}
