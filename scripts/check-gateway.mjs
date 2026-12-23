import assert from "node:assert/strict";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:8787");
const get = path => fetch(new URL(path, base), { signal: AbortSignal.timeout(5000) });
const [index, health, snapshot, missing] = await Promise.all([
  get("/"), get("/api/health"), get("/api/snapshot"), get("/api/does-not-exist"),
]);

assert.equal(index.status, 200, "serve the bundled index document");
assert.match(index.headers.get("content-security-policy") ?? "", /default-src 'self'/);
const html = await index.text();
const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)];
assert(scripts.length > 0, "index references a built script");
const bundles = [];
for (const [, path] of scripts) {
  const script = await get(path);
  assert.equal(script.status, 200, `serve built script ${path}`);
  bundles.push(await script.text());
}
// CI passes the revision it checked out. A local image built without one honestly says "Build unknown".
const expected = process.env.VIC_JAM_EXPECT_SHA;
if (expected) {
  assert.match(expected, /^[0-9a-f]{40}$/, "VIC_JAM_EXPECT_SHA is a full commit SHA");
  assert(bundles.some(code => code.includes(expected)), `the image carries build ${expected}`);
}
assert.equal(health.status, 200);
assert.equal(await health.text(), "ok");
assert.equal(snapshot.status, 200);
assert.equal(snapshot.headers.get("cache-control"), "no-store");
const data = await snapshot.json();
assert.equal(data.schemaVersion, 1);
assert(Number.isInteger(data.generatedAt));
assert.equal(data.sources.length, 3);
assert.equal(new Set(data.sources.map(source => source.id)).size, data.sources.length);
for (const source of data.sources) {
  assert.equal(source.samples.length, 90);
  assert(source.samples.every(Number.isFinite));
  assert.equal(source.value, source.samples.at(-1));
}
assert.equal(missing.status, 404);
for (const path of ["/documents", "/documents/"]) {
  const page = await get(path);
  assert.equal(page.status, 200, `serve the app shell at ${path}`);
  assert.equal(await page.text(), html, `${path} is the same build as /`);
}
console.log(`Gateway smoke check passed at ${base.origin}`);
