import assert from "node:assert/strict";
import test from "node:test";
import { website } from "./links.ts";
import { loadPreview, provider } from "./link-preview.ts";
import { applyBatch, createBoard, undoBatch, validateBoard } from "./model.ts";

const source = "https://en.wikipedia.org/wiki/Harbor?private=yes#key";
const card = { id: "ref", type: "link", x: 5, y: 15, width: 280, height: 68, label: source } as const;

test("only standalone web URLs, including query and fragment, become links", () => {
  assert.equal(website(` ${source}\n`)?.href, source);
  assert.equal(website("http://example.org")?.href, "http://example.org/");
  for (const label of ["javascript:alert(1)", "data:text/html,x", "file:///tmp/file", "https://user:pass@host/",
    "look https://example.org", "https://a.test https://b.test", "https://a.test\nhttps://b.test", "https:///example.org"]) {
    assert.equal(website(label), undefined);
    assert.throws(() => validateBoard({ ...createBoard(), nodes: [{ ...card, label }] }), /HTTP/);
  }
});

test("portable link keeps its URL, rejects hotlinks and undoes cleanly", () => {
  const before = createBoard();
  const board = applyBatch(before, { baseRevision: 0, edits: [{ type: "create", node: {
    ...card, preview: { title: "Harbor\u202e\nnotes", image: "https://127.0.0.1/track" },
  } }] });
  const restored = validateBoard(JSON.parse(JSON.stringify(board)));
  assert.equal(restored.nodes[0].label, source);
  assert.equal(restored.nodes[0].preview?.title, "Harbor notes");
  assert.equal(restored.nodes[0].preview?.image, undefined);
  assert.deepEqual(undoBatch(restored, before).nodes, []);
});

test("private, lookalike and unsupported sources stay local", () => {
  for (const url of ["https://localhost/", "http://127.1", "http://[::1]", "http://169.254.169.254/",
    "https://github.com.attacker.test/a/b", "https://github.com:8443/a/b", "https://github.com/a/b/issues",
    "https://en.wikipedia.org/wiki/Special%3ARandom", "https://example.com/article"]) assert.equal(provider(url), undefined);
  assert.equal(provider("https://github.com/demo/board?secret")?.endpoint, "https://api.github.com/repos/demo/board");
});

test("bounded credentialless reads retain text without an unsafe or corrupt thumbnail", async t => {
  const signal = new AbortController().signal;
  const calls: string[] = [];
  let image = "http://localhost/track";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    if (url === image) return new Response("not an image", { headers: { "Content-Type": "image/png" } });
    return Response.json({ title: "A\nHarbor", extract: "x".repeat(500), thumbnail: { source: image } });
  });
  const preview = await loadPreview(source, signal);
  assert.equal(preview?.title, "A Harbor");
  assert.equal(preview?.description?.length, 320);
  assert.deepEqual(calls, ["https://en.wikipedia.org/api/rest_v1/page/summary/Harbor"]);
  image = "https://upload.wikimedia.org/wikipedia/fixture.png";
  assert.equal((await loadPreview(source, signal))?.image, undefined);
  assert.equal(calls[2], image);
});

test("empty, oversized and blocked metadata never become a preview", async t => {
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  assert.equal(await loadPreview(source, signal), undefined);
  mock.mock.mockImplementation(async () => Response.json({ title: "x".repeat(65536) }));
  await assert.rejects(loadPreview(source, signal), /too large/);
  mock.mock.mockImplementation(async () => Response.json({ title: "Login" }, { status: 403 }));
  await assert.rejects(loadPreview(source, signal), /unavailable/);
});
