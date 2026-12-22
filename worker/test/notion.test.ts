import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { decodeJwt, SignJWT } from "jose";
import { website } from "../../app/src/board/links.ts";
import { isNotionHost, notionModes, notionPageId, notionRef, notionSource, type NotionPage } from "../../app/src/board/notion.ts";
import { applyBatch, createBoard, keepDocuments, omitSectionNotes, validateBoard } from "../../app/src/board/model.ts";
import { readGraph } from "../../app/src/board/graph-export.ts";
import { exportSvg } from "../../app/src/board/svg-export.ts";
import { parseBoardText, serializeBoardText } from "../../app/src/board/portable-file.ts";
import { resized } from "../../app/src/board/resize.ts";
import { startWebRuntime } from "./web-runtime.ts";

const origin = "https://vicjam.test";
const connectPath = "/api/notion/connect", callbackPath = "/api/notion/callback";
const page = "abcd".repeat(8), unknown = "4".repeat(32), nested = "3".repeat(32);
const browserLink = "https://app.notion.com/Synthetic-page-ABCDABCD-ABCD-ABCD-ABCD-ABCDABCDABCD?pvs=4#ignored";
const canonicalLink = `https://www.notion.so/${page}`;
const invalidBrowserLinks = [
  `https://app.notion.com.example.test/${page}`,
  `https://other.app.notion.com/${page}`,
  `https://notion.com/${page}`,
  "https://app.notion.com/not-a-page-id",
  `http://app.notion.com/${page}`,
  `https://app.notion.com:8443/${page}`,
  `https://user@app.notion.com/${page}`,
];
const secret = "42".repeat(32);
const start = (entryPoint?: URL) => startWebRuntime({ origin, entryPoint, bindings: {
  NOTION_CLIENT_ID: "fixture-id", NOTION_CLIENT_SECRET: "fixture-secret", NOTION_KEY: secret,
  NOTION_REDIRECT_URI: origin + "/api/notion/callback",
}, upstream: `
  let revoked = false, expireAccess = false, rateLimit = false, exchangeCount = 0, refreshCount = 0;
  const official = 'https://api.notion.com/v1';
  const page = ${JSON.stringify(page)};
  const rich = (text, extra = {}) => [{plain_text: text, ...extra}];
  const block = (id, type, value, has_children = false) => ({id, type, [type]: value, has_children});
  function token(reader, suffix = '') {
    const id = {alice: '1', bob: '2', other: '3'}[reader];
    return Response.json({workspace_id: (reader === 'other' ? '8' : '9').repeat(32), owner: {type: 'user', user: {id: id.repeat(32)}},
      access_token: 'fixture-access-' + reader + suffix, refresh_token: 'fixture-refresh-' + reader});
  }
  async function upstream(request) {
    const url = new URL(request.url);
    if (url.origin === 'https://fixture.test') {
      if (url.pathname === '/revoke') revoked = true;
      if (url.pathname === '/expire-access') expireAccess = true;
      if (url.pathname === '/rate-limit') rateLimit = true;
      return Response.json({exchangeCount, refreshCount});
    }
    if (!request.url.startsWith(official + '/') || request.headers.get('Notion-Version') !== '2026-12-01') {
      throw new Error('Unexpected Notion fixture request');
    }
    const auth = request.headers.get('Authorization');
    if (request.url === official + '/oauth/token' && request.method === 'POST') {
      if (auth !== 'Basic ' + btoa('fixture-id:fixture-secret')) throw new Error('Notion credentials were not sent to the token endpoint');
      const body = await request.json();
      if (body.grant_type === 'refresh_token' && body.refresh_token === 'fixture-refresh-alice') {
        refreshCount++;
        return token('alice', '-new');
      }
      if (body.grant_type !== 'authorization_code' || body.redirect_uri !== '${origin}/api/notion/callback' || !['alice','bob','other'].includes(body.code)) {
        throw new Error('Unexpected fixture exchange');
      }
      exchangeCount++;
      return token(body.code);
    }
    if (request.method !== 'GET') throw new Error('Notion content must be read only');
    if (expireAccess && auth === 'Bearer fixture-access-alice') return Response.json({}, {status: 401});
    if (auth === 'Bearer fixture-access-bob' || revoked) return Response.json({internal: 'private denial details'}, {status: 404});
    if (!['Bearer fixture-access-alice', 'Bearer fixture-access-alice-new', 'Bearer fixture-access-other'].includes(auth)) {
      throw new Error('Read used the wrong credentials');
    }
    if (request.url === official + '/pages/' + page) return Response.json({object: 'page', id: page,
      url: 'https://www.notion.so/secret-slug?credential=secret', properties: {Name: {type:'title', title:rich('Synthetic private title')}}});
    if (url.pathname === '/v1/blocks/' + page + '/children') {
      if (rateLimit && url.searchParams.has('start_cursor')) return Response.json({}, {status:429});
      if (url.searchParams.get('start_cursor') === 'fixture-next') return Response.json({has_more:false, results:[
        block('${unknown}', 'future_widget', {file:{url:'https://example.invalid/file?signature=synthetic-secret'}}, true),
        block('5'.repeat(32), 'child_page', {title:'Unrelated private title'}, true),
        block('6'.repeat(32), 'paragraph', {rich_text:rich('https://example.invalid/image?signature=synthetic-secret')}),
      ]});
      return Response.json({has_more:true, next_cursor:'fixture-next', results:[
        block('2'.repeat(32), 'bulleted_list_item', {rich_text:rich('Fixture summary')}, true)
      ]});
    }
    if (url.pathname === '/v1/blocks/' + '2'.repeat(32) + '/children') return Response.json({has_more:false, results:[
      block('${nested}', 'paragraph', {rich_text:rich('Nested fixture text', {annotations:{bold:true}, href:'https://www.notion.so/Fake-' + page + '?x=secret'})}),
    ]});
    throw new Error('Read wandered outside the explicit page or native child tree');
  }
` });

test("Notion consent survives Access and Notion navigations without relaxing Origin checks", { timeout: 15_000 }, async t => {
  const runtime = await start(new URL("./notion-runtime.mjs", import.meta.url));
  t.after(runtime.stop);
  const [alice, bob, wrongAudience] = await Promise.all([
    runtime.assertion("alice"), runtime.assertion("bob"), runtime.assertion("alice", "wrong-audience"),
  ]);
  const navigation = { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document" };
  const accessReturn = { ...navigation, "Sec-Fetch-Site": "cross-site", "Cf-Access-Jwt-Assertion": alice };
  const direct = { ...navigation, "Sec-Fetch-Site": "none", "Sec-Fetch-User": "?1" };
  const request = (path: string | URL, headers: Record<string, string>, method = "GET") =>
    runtime.fetch(path, { method, redirect: "manual", headers });
  const noCors = (response: Awaited<ReturnType<typeof request>>) => {
    for (const name of ["Origin", "Methods", "Headers", "Credentials"]) {
      assert.equal(response.headers.get("Access-Control-Allow-" + name), null);
    }
  };

  // The edge handles login. An unauthenticated request reaching the Worker still fails closed.
  assert.equal((await request(connectPath, direct)).status, 401);
  const first = await request(connectPath, { ...direct, "Cf-Access-Jwt-Assertion": alice });
  assert.equal(first.status, 200);
  assert.match(await first.text(), /Connect to Notion/);
  const screen = await request(connectPath, accessReturn); // Return from Access: no Origin on a navigation GET.
  assert.equal(screen.status, 200);
  noCors(screen);
  const match = /<form method="post" action="([^"]+)">/.exec(await screen.text());
  assert.ok(match);
  const [, formAction] = match;
  assert.equal(formAction, connectPath);
  const policy = screen.headers.get("Referrer-Policy");
  // Fetch's Origin-header algorithm makes a no-referrer navigation POST opaque even on its own origin.
  const form = { ...navigation, "Sec-Fetch-Site": "same-origin", "Sec-Fetch-User": "?1",
    "Content-Type": "application/x-www-form-urlencoded", "Cf-Access-Jwt-Assertion": alice };
  const deniedPost = async (headers: Record<string, string>, status: number) => {
    const response = await request(formAction, headers, "POST");
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Location"), null);
    assert.equal(response.headers.getSetCookie().length, 0);
    noCors(response);
    return response;
  };
  assert.deepEqual(await (await deniedPost({ ...form, Origin: "null" }, 403)).json(), { error: "Origin denied." });
  await deniedPost(form, 403);
  await deniedPost({ ...form, Origin: origin, "Cf-Access-Jwt-Assertion": wrongAudience }, 401);
  await deniedPost({ ...form, Origin: "https://untrusted.test", "Sec-Fetch-Site": "cross-site" }, 403);

  async function submitForm() {
    const begin = await request(formAction, { ...form, Origin: policy === "no-referrer" ? "null" : origin,
      ...(policy === "same-origin" && { Referer: origin + connectPath }) }, "POST");
    assert.equal(begin.status, 303, `Form navigation POST under Referrer-Policy: ${policy}`);
    assert.equal(policy, "same-origin");
    assert.equal(begin.headers.get("Referrer-Policy"), "no-referrer");
    noCors(begin);
    const authorize = new URL(begin.headers.get("Location")!);
    assert.equal(authorize.origin, "https://api.notion.com");
    assert.equal(authorize.pathname, "/v1/oauth/authorize");
    const callback = new URL(authorize.searchParams.get("redirect_uri")!);
    assert.equal(callback.href, origin + callbackPath);
    const state = authorize.searchParams.get("state")!;
    assert.match(state, /^[a-f0-9-]{36}$/);
    const nonce = "vicjam_notion_state=" + state;
    // The cookie stays off the Notion host; Lax allows it on the cross-site top-level callback GET.
    assert.deepEqual(begin.headers.getSetCookie(), [`${nonce}; Max-Age=300; Path=/api/notion/; HttpOnly; SameSite=Lax; Secure`]);
    callback.search = new URLSearchParams({ state, code: "alice" }).toString();
    return { callback, nonce };
  }

  function assertReturn(response: Awaited<ReturnType<typeof request>>) {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), connectPath);
    assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
    noCors(response);
  }
  async function deniedCallback(url: string | URL, headers: Record<string, string>) {
    const response = await request(url, headers);
    assertReturn(response);
    assert.ok(response.headers.getSetCookie().every(cookie => cookie.startsWith("vicjam_notion_state=; Max-Age=0;")));
  }

  const expired = await submitForm();
  const { NOTION_READERS } = await runtime.bindings<{
    NOTION_READERS: { getByName(name: string): { expirePendingState(): Promise<void> } };
  }>();
  const { iss, sub } = decodeJwt(alice);
  const owner = createHash("sha256").update(JSON.stringify([iss, sub])).digest("hex");
  await NOTION_READERS.getByName(owner).expirePendingState();
  // Even if a client resends the expired cookie, Worker-side expiry blocks the exchange.
  await deniedCallback(expired.callback, { ...accessReturn, Cookie: expired.nonce });

  const { callback, nonce } = await submitForm();
  const callbackHeaders = { ...accessReturn, Cookie: nonce };
  const missing = new URL(callback);
  missing.searchParams.delete("state");
  const invalid = new URL(callback);
  invalid.searchParams.set("state", "invalid");
  await deniedCallback(missing, callbackHeaders);
  await deniedCallback(invalid, callbackHeaders);
  await deniedCallback(callback, accessReturn); // Another browser lacks the nonce cookie.
  await deniedCallback(callback, { ...callbackHeaders, "Cf-Access-Jwt-Assertion": bob });
  await deniedCallback(callback, { ...callbackHeaders, "Cf-Access-Jwt-Assertion": "invalid" });
  await deniedCallback(new URL(callback.pathname + callback.search, "https://other.vicjam.test"), callbackHeaders);
  assert.equal((await request(new URL(connectPath, "https://other.vicjam.test"), accessReturn)).status, 503);

  for (const source of ["null", "https://untrusted.test"]) {
    const headers = { ...callbackHeaders, Origin: source };
    for (const response of [await request(connectPath, headers), await request(callback, headers),
      await request(callback, { ...headers, "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty" }),
      await request(callbackPath, { ...headers, "Access-Control-Request-Method": "GET" }, "OPTIONS"),
      await request("/api/desktop-session", headers)]) {
      assert.equal(response.status, 403);
      assert.equal(response.headers.getSetCookie().length, 0);
      noCors(response);
    }
  }
  assert.equal((await request(callback, { ...callbackHeaders, Origin: origin }, "PUT")).status, 405);
  const exchanges = async () => (await (await runtime.upstream("/counts")).json() as { exchangeCount: number }).exchangeCount;
  assert.equal(await exchanges(), 0);

  const returned = await request(callback, callbackHeaders); // Notion redirect: no Origin, with the nonce.
  assertReturn(returned);
  const [clear, session] = returned.headers.getSetCookie();
  assert.equal(clear, "vicjam_notion_state=; Max-Age=0; Path=/api/notion/; HttpOnly; SameSite=Lax; Secure");
  assert.match(session, /^vicjam_notion=[^;]+; Max-Age=28800; Path=\/api\/notion\/; HttpOnly; SameSite=Lax; Secure$/);
  const connected = await request(returned.headers.get("Location")!, { ...accessReturn, Cookie: session.split(";")[0] });
  assert.equal(connected.status, 200);
  assert.match(await connected.text(), /Connected\. Return to your board/);
  await deniedCallback(callback, callbackHeaders); // Match the old cookie again to prove Worker state was consumed.
  assert.equal(await exchanges(), 1);
});

test("Canvas paste and linked Notes recognize official Notion browser links", () => {
  for (const source of [browserLink, canonicalLink]) {
    const pasted = website(source);
    assert.ok(pasted && isNotionHost(pasted), "canvas paste must choose Notion over generic preview");
    assert.equal(notionPageId(pasted.href), page);
    assert.equal(notionPageId(source), page, "linked Notes source form");
  }
  assert.equal(notionSource(page), canonicalLink);
  for (const invalid of invalidBrowserLinks) {
    assert.equal(notionPageId(invalid), undefined, invalid);
    const pasted = website(invalid);
    if (pasted) assert.equal(notionPageId(pasted.href), undefined, invalid);
  }
});

test("Notion OAuth and board reads isolate readers, references, permissions and native content", { timeout: 40_000 }, async t => {
  const runtime = await start();
  t.after(runtime.stop);
  const [alice, bob, other] = await Promise.all(["alice", "bob", "other"].map(name => runtime.assertion(name)));
  function call(path: string, auth: string, options: { method?: string; body?: object; cookie?: string; bearer?: string; source?: string } = {}) {
    const { method = "POST", body = {}, cookie, bearer, source = origin } = options;
    return runtime.fetch(path, { method, redirect: "manual", body: method === "GET" ? undefined : JSON.stringify(body), headers: {
      "Cf-Access-Jwt-Assertion": auth, Origin: source, "Content-Type": "application/json",
      ...(cookie && { Cookie: cookie }), ...(bearer && { Authorization: "Bearer " + bearer }),
    } });
  }
  const api = (action: string, auth: string, body: object, cookie?: string) => call(`/api/notion/${action}`, auth, { body, cookie });
  const url = `https://synthetic.notion.site/Private-slug-${page}?pvs=4&sig=synthetic-secret#ignored`;
  assert.equal(notionPageId(url), page);
  assert.equal(notionPageId(`https://synthetic.notion.site.external.test/${page}`), undefined);
  assert.equal(notionPageId(`https://synthetic.notion.site@external.test/${page}`), undefined);
  assert.equal(notionPageId(`https://other@www.notion.so/${page}`), undefined);
  assert.equal(notionPageId(`http://www.notion.so/${page}`), undefined);
  assert.equal((await api("link", "invalid-access", { url, pending: true })).status, 401);
  assert.equal((await call("/api/notion/link", alice, { body: { url }, source: "https://untrusted.test" })).status, 403);
  const awaiting = await api("link", alice, { url: canonicalLink, pending: true });
  const { ref: unconnected } = await awaiting.json() as { ref: string };
  assert.match(unconnected, notionRef);
  assert.equal((await api("read", alice, { ref: unconnected, mode: "full" })).status, 401);
  for (const invalid of [`https://external.test/${page}`, ...invalidBrowserLinks]) {
    assert.equal((await api("link", alice, { url: invalid, pending: true })).status, 400, invalid);
  }

  async function oauth(reader: string, auth: string) {
    const begin = await api("connect", auth, {});
    assert.equal(begin.status, 303);
    const target = new URL(begin.headers.get("Location")!);
    assert.equal(target.searchParams.get("owner"), "user");
    assert.equal(target.searchParams.get("redirect_uri"), origin + "/api/notion/callback");
    const state = begin.headers.getSetCookie()[0].split(";")[0];
    const callbackPath = `/api/notion/callback?state=${target.searchParams.get("state")}&code=${reader}`;
    if (reader === "alice") {
      const wrongPrincipal = await call(callbackPath, other, { method: "GET", cookie: state });
      assert.ok(!wrongPrincipal.headers.getSetCookie().some(cookie => cookie.startsWith("vicjam_notion=")));
      const wrongBrowser = await call(callbackPath, auth, { method: "GET" });
      assert.equal(wrongBrowser.headers.getSetCookie().length, 0);
    }
    const callback = await call(callbackPath, auth, { method: "GET", cookie: state });
    assert.equal(callback.headers.get("Location"), "/api/notion/connect");
    assert.equal(callback.headers.get("Referrer-Policy"), "no-referrer");
    const session = callback.headers.getSetCookie().find(cookie => cookie.startsWith("vicjam_notion="))!;
    assert.ok(session, `No signed session; fixture exchange counters: ${await (await runtime.upstream("/counts")).text()}`);
    assert.match(session, /HttpOnly.*SameSite=Lax.*Secure/);
    if (reader === "alice") {
      const replay = await call(callbackPath, auth, { method: "GET", cookie: state });
      assert.ok(!replay.headers.getSetCookie().some(cookie => cookie.startsWith("vicjam_notion=")));
    }
    return session.split(";")[0];
  }
  const readerA = await oauth("alice", alice), readerB = await oauth("bob", bob), readerOther = await oauth("other", other);
  assert.equal((await (await runtime.upstream("/counts")).json() as { exchangeCount: number }).exchangeCount, 3);
  const first = await api("read", alice, { ref: unconnected, mode: "title" }, readerA);
  const canonical = await first.json() as NotionPage;
  assert.equal(canonical.title, "Synthetic private title");
  assert.equal(canonical.page, page);
  const linked = await api("link", alice, { url: browserLink }, readerA);
  assert.equal(linked.status, 200);
  const { ref } = await linked.json() as { ref: string };
  assert.match(ref, notionRef);
  for (const [principal, cookie] of [[bob, readerB], [other, readerOther]]) {
    const denied = await api("read", principal, { ref, mode: "full" }, cookie);
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "denied" });
  }
  assert.equal((await api("read", bob, { ref, mode: "full" }, readerA)).status, 401);
  for (const mode of notionModes) {
    const response = await api("read", alice, { ref, mode }, readerA);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json() as NotionPage;
    assert.equal(body.page, canonical.page);
    assert.equal(body.title, "Synthetic private title");
    assert.equal(body.subtitle, mode === "subtitle" ? "Fixture summary" : undefined);
    assert.equal(body.excerpt?.includes("Nested fixture text") ?? false, mode === "excerpt");
    assert.equal(!!body.blocks.length, mode === "full");
    if (mode === "full") {
      assert.deepEqual(body.blocks.map(block => block.type), ["bulleted_list_item", "future_widget", "child_page", "paragraph"]);
      assert.equal(body.blocks[0].children?.[0].id, nested);
      assert.deepEqual(body.blocks[0].children?.[0].text, [{ text: "Nested fixture text", href: notionSource(page), marks: ["bold"] }]);
      assert.equal(body.blocks[1].reference, true);
      assert.equal(notionSource(body.page, body.blocks[1].id), `https://www.notion.so/${page}#${unknown}`);
      assert.doesNotMatch(JSON.stringify(body), /synthetic-secret|secret-slug|Unrelated private title|fixture-access/);
    }
  }

  const board = createBoard("Synthetic board");
  const route = `/api/boards/${board.id}`;
  const owner = "e".repeat(64), viewer = "d".repeat(64);
  assert.equal((await call(route, alice, { bearer: owner, body: { board } })).status, 201);
  const section = { id: "section", type: "section", label: "Section", x: 0, y: 0, width: 420, height: 360 } as const;
  const card = { id: "card", type: "link", label: "Notion page", parentId: section.id, x: 40, y: 70, width: 300, height: 144 } as const;
  const nestedSection = { ...section, id: "nested", x: 245, y: 220, width: 160, height: 130, parentId: section.id };
  const dormant = "exact\r\n  trailing text  \r\n";
  const draft = validateBoard({ ...board, nodes: [{ ...section, notes: dormant }, nestedSection] });
  const next = applyBatch(draft, { baseRevision: 0, edits: [
    { type: "updateNode", id: section.id, patch: { notion: { ref }, notes: undefined } },
    { type: "create", node: { ...card, notion: { ref, mode: "full" } } },
  ] });
  assert.equal(keepDocuments(omitSectionNotes(draft, new Set([section.id])), next).nodes[0].notes, undefined);
  assert.equal(keepDocuments(draft, next).nodes[0].notion?.ref, ref);
  assert.equal(applyBatch(next, { baseRevision: 1, edits: [{ type: "updateNode", id: section.id, patch: { notion: undefined } }] }).nodes[0].notes, undefined);
  assert.throws(() => validateBoard({ ...next, nodes: [{ ...next.nodes[0], notes: dormant }] }), /cannot carry/);
  assert.equal(next.nodes[1].notion, undefined);
  const edit = resized(card, { x: 40, y: 60 }, "se");
  const resizedBoard = applyBatch(next, { baseRevision: 1, edits: [{ type: "updateNode", id: card.id, patch: edit }] });
  const portable = serializeBoardText(resizedBoard);
  const reopened = parseBoardText(portable, validateBoard).nodes[2];
  assert.equal(reopened.height, 204);
  assert.equal(reopened.notion?.mode, "full");
  assert.equal((await api("read", alice, { ref: reopened.notion?.ref, mode: reopened.notion?.mode }, readerA)).status, 200);
  assert.doesNotMatch(portable, new RegExp(`${page}|Private-slug|fixture-access|trailing text|Synthetic private title`));
  const svg = await exportSvg(resizedBoard, section.id);
  assert.match(svg, /\[Notion page\]/);
  for (const publicData of [svg, JSON.stringify(readGraph(resizedBoard))]) {
    assert.ok(!publicData.includes(ref));
    assert.doesNotMatch(publicData, new RegExp(`${page}|trailing text|Synthetic private title`));
  }
  const legacy = validateBoard({ ...board, nodes: [{ ...card, parentId: undefined, label: url, preview: { title: "Old private metadata" } }] });
  assert.deepEqual(legacy.nodes[0].notion, { mode: "title" });
  assert.doesNotMatch(JSON.stringify(legacy), /Old private metadata|Private-slug/);

  assert.equal((await call(route, alice, { method: "PUT", bearer: owner, body: { board: resizedBoard, baseRevision: 0, requestId: "synthetic" } })).status, 200);
  assert.equal((await call(route + "/viewer", alice, { method: "PUT", bearer: owner, body: { viewerToken: viewer } })).status, 200);
  const scope = { board: board.id, node: section.id, view: true };
  const body = { scope, ref, mode: "title" };
  assert.equal((await api("read", alice, body, readerA)).status, 403);
  assert.equal((await call("/api/notion/read", alice, { bearer: viewer, body: { ...body, ref: unconnected }, cookie: readerA })).status, 403);
  assert.equal((await call("/api/notion/read", alice, { bearer: viewer, body, cookie: readerA })).status, 200);
  assert.equal((await call(route + "/viewer", alice, { method: "DELETE", bearer: owner })).status, 200);
  assert.equal((await call("/api/notion/read", alice, { bearer: viewer, body, cookie: readerA })).status, 403);

  const cloudBoard = createBoard();
  const editPath = `/api/boards/${cloudBoard.id}/edit`;
  assert.equal((await call(editPath, alice, { body: { board: cloudBoard } })).status, 201);
  const cloudLink = await api("link", alice, { url, cloud: cloudBoard.id }, readerA);
  const { ref: cloudRef } = await cloudLink.json() as { ref: string };
  assert.match(cloudRef, notionRef);
  const cloudRead = { ref: cloudRef, mode: "title" };
  assert.equal((await api("read", alice, cloudRead, readerA)).status, 403);
  const cloudSnapshot = applyBatch(cloudBoard, { baseRevision: 0, edits: [
    { type: "create", node: { ...section, notion: { ref: cloudRef } } },
  ] });
  assert.equal((await call(editPath, alice, { method: "PUT", body: { board: cloudSnapshot, baseRevision: 0, requestId: "link-section" } })).status, 200);
  assert.equal((await api("read", alice, { ...cloudRead, scope: { board: cloudBoard.id, node: section.id } }, readerA)).status, 200);
  assert.equal((await api("read", alice, cloudRead, readerA)).status, 200); // File copy still checks the original cloud board.

  const encode = new TextEncoder();
  const root = await crypto.subtle.importKey("raw", Buffer.from(secret, "hex"), "HKDF", false, ["deriveBits"]);
  const sessionKey = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: encode.encode("vic-jam:notion:v1"),
    info: encode.encode("session") }, root, 256));
  const active = JSON.parse(Buffer.from(readerA.split(".")[1], "base64url").toString()) as { sub: string; jti: string };
  const expired = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(active.sub).setJti(active.jti)
    .setAudience("vic-jam-notion").setExpirationTime(Math.floor(Date.now() / 1000) - 1).sign(sessionKey);
  assert.equal((await api("read", alice, { ref, mode: "title" }, "vicjam_notion=" + expired)).status, 401);
  await runtime.upstream("/expire-access");
  assert.equal((await api("read", alice, { ref, mode: "title" }, readerA)).status, 200);
  assert.equal((await (await runtime.upstream("/counts")).json() as { refreshCount: number }).refreshCount, 1);
  await runtime.upstream("/rate-limit");
  const partial = await (await api("read", alice, { ref, mode: "full" }, readerA)).json() as NotionPage;
  assert.equal(partial.limited, true);
  assert.deepEqual(partial.blocks.map(block => block.type), ["bulleted_list_item"]);
  await runtime.upstream("/revoke");
  assert.deepEqual(await (await api("read", alice, { ref, mode: "full" }, readerA)).json(), { error: "denied" });
  await api("disconnect", alice, {}, readerA);
  assert.equal((await api("read", alice, { ref, mode: "title" }, readerA)).status, 401);
});
