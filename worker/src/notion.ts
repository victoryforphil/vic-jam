import { CompactEncrypt, compactDecrypt, jwtVerify, SignJWT } from "jose";
import { notionModes, notionPageId, notionRef } from "../../app/src/board/notion.ts";
import { bearerGrant, digest, siteIdentity, type AuthSettings } from "./auth.ts";
import { payload, safeBoardId } from "./http.ts";
import { fields, notionApi, NotionError, notionId, readNotionPage } from "./notion-content.ts";
import { sessionSeconds, type NotionSettings } from "./notion-session.ts";

type Bindings = Env & AuthSettings & NotionSettings;
type Reference = { page: string; workspace?: string; cloud?: string };
const encoder = new TextEncoder();
const sessionName = "vicjam_notion", stateName = "vicjam_notion_state";
const prefix = "/api/notion/";

function cookie(request: Request, name: string) {
  return request.headers.get("Cookie")?.split(/;\s*/).find(part => part.startsWith(name + "="))?.slice(name.length + 1);
}

function setCookie(headers: Headers, url: URL, name: string, value: string, age: number) {
  headers.append("Set-Cookie", `${name}=${value}; Max-Age=${age}; Path=${prefix}; HttpOnly; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`);
}

async function key(env: NotionSettings, purpose: string) {
  const root = await crypto.subtle.importKey("raw", Uint8Array.from(env.NOTION_KEY!.match(/../g)!, hex => parseInt(hex, 16)),
    "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("vic-jam:notion:v1"),
    info: encoder.encode(purpose) }, root, 256));
}

async function generationFor(request: Request, env: NotionSettings, owner: string) {
  const value = cookie(request, sessionName);
  if (!value || value.length > 1024) return;
  try {
    const { payload } = await jwtVerify(value, await key(env, "session"), {
      algorithms: ["HS256"], audience: "vic-jam-notion", subject: owner, requiredClaims: ["exp", "jti"],
    });
    return payload.jti;
  } catch { return undefined; }
}

async function seal(env: NotionSettings, ref: Reference) {
  return "n1." + await new CompactEncrypt(encoder.encode(JSON.stringify(ref)))
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).encrypt(await key(env, "reference"));
}

async function unseal(env: NotionSettings, value: unknown): Promise<Reference | undefined> {
  if (typeof value !== "string" || !notionRef.test(value)) return;
  try {
    const { plaintext } = await compactDecrypt(value.slice(3), await key(env, "reference"), {
      keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"],
    });
    return JSON.parse(new TextDecoder().decode(plaintext)) as Reference;
  } catch { return undefined; }
}

export async function handleNotion(request: Request, env: Bindings, url: URL, headers: Headers) {
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
  const action = url.pathname.slice(prefix.length);
  const callback = url.origin + prefix + "callback";
  const returnToConnect = () => {
    headers.set("Location", prefix + "connect");
    return new Response(null, { status: 303, headers });
  };
  const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (!env.NOTION_CLIENT_ID || !env.NOTION_CLIENT_SECRET || !/^[a-f0-9]{64}$/i.test(env.NOTION_KEY ?? "") ||
      (url.protocol !== "https:" && !loopback) || env.NOTION_REDIRECT_URI !== callback || !env.NOTION_READERS) {
    return action === "callback" ? returnToConnect() : fail("unconfigured", 503);
  }
  const identity = await siteIdentity(request, env);
  if (!identity) return action === "callback" ? returnToConnect() : fail("sign-in", 401);
  const owner = await digest(identity);
  const reader = env.NOTION_READERS.getByName(owner);
  const requestOrigin = request.headers.get("Origin");
  const isLocalClient = loopback && requestOrigin && headers.get("Access-Control-Allow-Origin") === requestOrigin;
  if (request.method === "POST" && requestOrigin !== url.origin && !isLocalClient) return fail("denied", 403);

  try {
    if (action === "callback" && request.method === "GET") {
      const state = url.searchParams.get("state"), code = url.searchParams.get("code");
      const expected = cookie(request, stateName);
      if (!state || state !== expected || !/^[0-9a-f-]{36}$/.test(state)) return returnToConnect();
      setCookie(headers, url, stateName, "", 0);
      const generation = await reader.finish(await digest(state), !url.searchParams.has("error") && code && code.length < 1024 ? code : null)
        .catch(() => undefined);
      if (generation) {
        const signed = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(owner)
          .setAudience("vic-jam-notion").setJti(generation).setExpirationTime(`${sessionSeconds}s`).sign(await key(env, "session"));
        setCookie(headers, url, sessionName, signed, sessionSeconds);
      }
      return returnToConnect();
    }

    const generation = await generationFor(request, env, owner);
    if (action === "connect" && request.method === "GET") {
      const connected = generation && await reader.grant(generation);
      // no-referrer makes a browser form POST send Origin: null even to this origin.
      headers.set("Referrer-Policy", "same-origin");
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set("Content-Security-Policy", "default-src 'none'; form-action 'self' https://api.notion.com https://www.notion.so https://app.notion.com; frame-ancestors 'none'; base-uri 'none'");
      return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Vic Jam · Notion</title>
        <h1>Notion for Vic Jam</h1><p>${connected ? "Connected. Return to your board and refresh the Notion view." : "Connect your own Notion account and choose which pages to share with Vic Jam."}</p>
        <form method="post" action="${prefix}connect"><button>${connected ? "Reconnect or change page access" : "Connect to Notion"}</button></form>
        ${connected ? `<form method="post" action="${prefix}disconnect"><button>Sign out of Notion in Vic Jam</button></form>` : ""}
        <p>Connecting never publishes a board or changes a Notion page.</p></html>`, { headers });
    }
    if (request.method !== "POST") return fail("denied", 405);
    if (!isLocalClient && action === "connect") {
      const state = crypto.randomUUID();
      await reader.begin(await digest(state));
      setCookie(headers, url, stateName, state, 300);
      const query = new URLSearchParams({ owner: "user", client_id: env.NOTION_CLIENT_ID, redirect_uri: callback,
        response_type: "code", state });
      headers.set("Location", notionApi + "/oauth/authorize?" + query);
      return new Response(null, { status: 303, headers });
    }
    if (!isLocalClient && action === "disconnect") {
      await reader.disconnect();
      setCookie(headers, url, stateName, "", 0);
      setCookie(headers, url, sessionName, "", 0);
      return returnToConnect();
    }
    if (action === "session") {
      return Response.json({ owner, draftKey: Array.from(await key(env, "draft:" + owner), byte => byte.toString(16).padStart(2, "0")).join("") }, { headers });
    }
    if (action !== "link" && action !== "read") return fail("denied", 404);
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return fail("denied", 415);
    const bytes = await payload(request, 4096);
    if (!bytes) return fail("denied", 400);
    let input;
    try { input = fields(JSON.parse(new TextDecoder().decode(bytes))); }
    catch { return fail("denied", 400); }
    const mode = notionModes.find(mode => mode === input.mode);
    const linking = action === "link";
    let ref: Reference | undefined;
    if (linking && typeof input.url === "string") {
      const page = notionPageId(input.url);
      if (!page) return fail("denied", 400);
      const cloud = input.cloud;
      if (cloud !== undefined && (typeof cloud !== "string" || !safeBoardId.test(cloud) ||
          (await env.BOARDS.getByName(cloud).read({ identity: owner })).status !== 200)) return fail("denied", 403);
      ref = { page, ...(typeof cloud === "string" && { cloud }) };
      // Paste can save an opaque placeholder before consent. The Notion page API must still authorize every read.
      if (input.pending === true) return Response.json({ ref: await seal(env, ref) }, { headers });
    } else if (!linking && input.scope !== undefined) {
      const { board, node, view } = fields(input.scope);
      if (typeof board !== "string" || !safeBoardId.test(board) || typeof node !== "string" || !mode) return fail("denied", 400);
      const room = env.BOARDS.getByName(board);
      const bearer = view === true ? bearerGrant(request) : undefined;
      const result = view === true ? bearer && await room.view(await digest(bearer)) : await room.read({ identity: owner });
      if (!result || !("board" in result)) return fail("denied", 403);
      const saved = result.board.nodes.find(item => item.id === node)?.notion?.ref;
      if (!saved || saved !== input.ref) return fail("denied", 403);
      ref = await unseal(env, saved);
      if (ref?.cloud && ref.cloud !== board) return fail("denied", 403);
    } else if (!linking && mode) {
      ref = await unseal(env, input.ref);
      if (ref?.cloud) {
        // An editable JSON copy can reopen a cloud reference, but not bypass its original board.
        const result = await env.BOARDS.getByName(ref.cloud).read({ identity: owner });
        if (!("board" in result) || !result.board.nodes.some(node => node.notion?.ref === input.ref)) return fail("denied", 403);
      }
    }
    if (!ref || !notionId(ref.page)) return fail("denied", 400);
    let grant = generation && await reader.grant(generation);
    if (!generation || !grant) return fail("connect", 401);
    if (ref.workspace && ref.workspace !== grant.workspace) return fail("denied", 403);

    const pageId = ref.page;
    let page;
    try {
      page = await readNotionPage(pageId, grant.access, !linking && mode !== "title");
    } catch (error) {
      if (!(error instanceof NotionError) || error.status !== 401) throw error;
      grant = await reader.refresh(generation, grant.access).catch(() => undefined);
      if (!grant || (ref.workspace && grant.workspace !== ref.workspace)) return fail("connect", 401);
      page = await readNotionPage(pageId, grant.access, !linking && mode !== "title");
    }
    if (!(await reader.grant(generation))) return fail("connect", 401);
    if (linking) return Response.json({ ref: await seal(env, { ...ref, workspace: grant.workspace }) }, { headers });
    return Response.json({ ...page, blocks: mode === "full" ? page.blocks : [],
      subtitle: mode === "subtitle" ? page.subtitle : undefined, excerpt: mode === "excerpt" ? page.excerpt : undefined }, { headers });
  } catch (error) {
    if (error instanceof NotionError && error.status === 401) return fail("connect", 401);
    if (error instanceof NotionError && [403, 404].includes(error.status)) return fail("denied", 403);
    return fail("unavailable", 503);
  }
}
