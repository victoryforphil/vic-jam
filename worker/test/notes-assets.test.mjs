import assert from "node:assert/strict";
import { get as httpGet } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { unstable_startWorker } from "wrangler";

// Build app/dist first; use the deployed Wrangler routing configuration, not a mock asset binding.
test("built Worker serves current Notes chunks, never HTML for missing chunks", async t => {
  const worker = await unstable_startWorker({
    config: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
    dev: { server: { hostname: "127.0.0.1", port: 0 }, persist: false, inspector: false },
  });
  t.after(() => worker.dispose());
  const origin = await worker.url;
  // fetch() overwrites Sec-Fetch-Mode; send it unchanged to exercise browser routing.
  const get = (path, mode) => new Promise((resolve, reject) => {
    httpGet(new URL(path, origin), { headers: { "Sec-Fetch-Mode": mode } }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => resolve(new Response(Buffer.concat(chunks), {
        status: response.statusCode, headers: response.headers,
      })));
    }).on("error", reject);
  });

  const board = "/b/00000000-0000-4000-8000-000000000000";
  const page = await get("/", "navigate");
  assert.equal(page.status, 200);
  const shell = await page.text();
  for (const path of [board, `${board}/`, "/desktop", "/documents", "/documents/"]) {
    const response = await get(path, "navigate");
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("Content-Type"), /^text\/html/);
    assert.equal(await response.text(), shell);
  }
  const entry = /<script[^>]+src="(\/assets\/[^"/]+\.js)"/.exec(shell)?.[1];
  assert.ok(entry, "expected a root-relative module entry");
  const script = await get(entry, "cors");
  assert.equal(script.status, 200);
  assert.match(script.headers.get("Content-Type"), /javascript/);
  const main = await script.text();
  for (const [name, extension, mime] of [
    ["editor", "js", /javascript/], ["blocks", "js", /javascript/], ["blocks", "css", /text\/css/],
  ]) {
    const chunk = new RegExp(`notes-${name}-[\\w-]+\\.${extension}\\b`).exec(main)?.[0];
    assert.ok(chunk, `expected lazy notes-${name} ${extension}`);
    const response = await get(`/assets/${chunk}`, "cors");
    assert.equal(response.status, 200, chunk);
    assert.match(response.headers.get("Content-Type"), mime);
    await response.arrayBuffer();
  }

  for (const path of ["/documents/extra", "/documentsx"]) assert.equal((await get(path, "navigate")).status, 404, path);

  const stale = "/assets/notes-editor-CbHSSIEh.js";
  for (const [path, mode] of [[stale, "cors"], [stale, "navigate"], [`/b${stale}`, "cors"], [`${board}${stale}`, "cors"]]) {
    const response = await get(path, mode);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(response.headers.get("Content-Type") ?? "", /html/i);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    await response.text();
  }
  const api = await get("/api/unknown", "navigate");
  assert.equal(api.status, 404);
  assert.match(api.headers.get("Content-Type"), /application\/json/);
  await api.json();
});
