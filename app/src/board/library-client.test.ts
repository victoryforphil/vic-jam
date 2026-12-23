import assert from "node:assert/strict";
import test from "node:test";
import { LibraryError, libraryService } from "./library-client.ts";

const json = (body: unknown, status = 200, type = "application/json") =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": type } });
const kind = async (fetcher: typeof fetch) => {
  try { await libraryService("https://jam.example.test", fetcher).list({ sort: "opened", query: "", offset: 0 }); return "ok"; }
  catch (error) { return (error as LibraryError).kind; }
};

test("responses map to sign-in, offline, server and conflict states", async () => {
  assert.equal(await kind(async () => json({ entries: [], libraryId: "a", total: 0, serverTime: 1 })), "ok");
  assert.equal(await kind(async () => json({ error: "Sign in" }, 403)), "signin");
  assert.equal(await kind(async () => new Response(null, { status: 401 })), "signin");
  // Access answers an expired session with a redirect, then an HTML page.
  assert.equal(await kind(async () => ({ type: "opaqueredirect", status: 0, headers: new Headers(), ok: false }) as unknown as Response), "signin");
  assert.equal(await kind(async () => new Response("<html>Sign in</html>", { status: 200, headers: { "Content-Type": "text/html" } })), "signin");
  assert.equal(await kind(async () => new Response("<html>Login</html>", { status: 200 })), "signin");
  assert.equal(await kind(async () => { throw new TypeError("network"); }), "offline");
  assert.equal(await kind(async () => json({ error: "down" }, 503)), "server");
  assert.equal(await kind(async () => new Response("bad gateway", { status: 502, headers: { "Content-Type": "text/plain" } })), "server");
  assert.equal(await kind(async () => json({ error: "x" }, 400)), "invalid");
});

test("requests stay same-origin, carry no credentials of their own and never follow redirects", async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const service = libraryService("https://jam.example.test", async (url, init) => {
    seen.push({ url: String(url), init: init! });
    return json({ rows: [], outcome: "added", entry: {}, title: "t", revision: 1, editedAt: null });
  });
  await service.list({ sort: "title", query: "heron & kelp", offset: 50 });
  await service.open("00000000-0000-4000-8000-000000000001");
  await service.rename("00000000-0000-4000-8000-000000000001", "New", 3, "req-1");
  await service.remove("00000000-0000-4000-8000-000000000001");
  assert.equal(seen[0].url, "https://jam.example.test/api/library?sort=title&q=heron+%26+kelp&offset=50");
  assert.deepEqual(seen.map(call => call.init.method), ["GET", "POST", "PUT", "DELETE"]);
  for (const call of seen) {
    assert.equal(call.init.redirect, "manual");
    assert.equal(call.init.credentials, "same-origin");
    assert.equal(new Headers(call.init.headers).has("Authorization"), false);
  }
  assert.deepEqual(JSON.parse(seen[2].init.body as string), { title: "New", baseRevision: 3, requestId: "req-1" });
});

test("a 409 carries the live title and revision for rename recovery", async () => {
  const service = libraryService("https://jam.example.test", async () => json({ error: "changed", revision: 7, title: "Live" }, 409));
  await assert.rejects(service.rename("00000000-0000-4000-8000-000000000001", "X", 1, "r"), (error: LibraryError) =>
    error.kind === "conflict" && error.detail.revision === 7 && error.detail.title === "Live");
  const full = libraryService("https://jam.example.test", async () => json({ error: "full", outcome: "full" }, 409));
  await assert.rejects(full.open("00000000-0000-4000-8000-000000000001"), (error: LibraryError) => error.kind === "full");
});
