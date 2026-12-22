import assert from "node:assert/strict";
import test from "node:test";
import { website } from "./links.ts";
import { loadPreview, provider } from "./link-preview.ts";
import { boundedRaster } from "./preview-raster.ts";
import { applyBatch, createBoard, undoBatch, validateBoard } from "./model.ts";
import { moveEdits, placementEdits, resizeEdits, subtree } from "./sections.ts";
import { exportGraph } from "./graph-export.ts";
import { exportSvg } from "./svg-export.ts";

const source = "https://en.wikipedia.org/wiki/Harbor?private=yes#key";
const card = { id: "ref", type: "link", x: 5, y: 15, width: 280, height: 68, label: source } as const;
const youtube = "https://www.youtube.com/watch?v=RfcPlan_071&tracking=synthetic#intro";
const youtubeApi = "https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DRfcPlan_071&format=json";
const youtubeHero = "https://i.ytimg.com/vi/RfcPlan_071/hqdefault.jpg";
const vimeo = "https://vimeo.com/710000071?tracking=synthetic#intro";
const vimeoApi = "https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F710000071&width=480";
const vimeoHero = "https://i.vimeocdn.com/video/271000071-d_480x270";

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

test("pasted cards move with their section and leave it when a preview outgrows the frame", () => {
  const frame = { ...card, type: "section" as const, id: "frame", label: "Notes", width: 400, height: 160 };
  const board = validateBoard({ ...createBoard(), nodes: [frame] });
  const placed = applyBatch(board, { baseRevision: 0, edits: placementEdits(board, card) });
  assert.equal(placed.nodes[1].parentId, frame.id);
  const moved = applyBatch(placed, { baseRevision: 1,
    edits: moveEdits(placed, frame, subtree(placed, frame.id), { x: 20, y: -10 }) });
  assert.deepEqual([moved.nodes[1].x, moved.nodes[1].y], [25, 5]);
  const size = { width: card.width, height: 242, preview: { title: "Signal Harbor" } };
  const enriched = applyBatch(moved, { baseRevision: 2, edits: resizeEdits(moved, moved.nodes[1], size) });
  assert.equal(enriched.nodes[1].parentId, undefined);
  assert.equal(enriched.nodes[1].preview?.title, "Signal Harbor");
  assert.deepEqual(undoBatch(enriched, moved).nodes, moved.nodes);
});

test("derived exports keep card geometry without disclosing sources or preview data", async () => {
  const board = validateBoard({ ...createBoard(), nodes: [
    { ...card, label: source + "<private=yes>", preview: { title: "Private harbor notes" } },
  ] });
  const graph = exportGraph(board);
  const svg = await exportSvg(board);
  assert.equal(JSON.parse(graph).nodes[0].label, "");
  assert.match(svg, /id="node-ref"><rect x="5" y="15" width="280" height="68"/);
  assert.match(svg, /\[link\]/);
  assert.doesNotMatch(graph + svg, /wikipedia|private=yes|Private harbor notes/);
});

test("private, lookalike and unsupported sources stay local", () => {
  for (const url of ["https://localhost/", "http://127.1", "http://[::1]", "http://169.254.169.254/",
    "https://github.com.attacker.test/a/b", "https://github.com:8443/a/b", "https://github.com/a/b/issues",
    "https://en.wikipedia.org/wiki/Special%3ARandom", "https://example.com/article"]) assert.equal(provider(url), undefined);
  assert.equal(provider("https://github.com/demo/board?secret")?.endpoint, "https://api.github.com/repos/demo/board");
});

test("video sources map only canonical public identifiers to fixed API endpoints", async t => {
  assert.equal(provider(youtube)?.endpoint, youtubeApi);
  assert.equal(provider("http://youtu.be/RfcPlan_071?t=29")?.endpoint, youtubeApi);
  assert.equal(provider(vimeo)?.endpoint, vimeoApi);
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected fetch"); });
  for (const url of [
    "https://www.youtube.com.evil.test/watch?v=RfcPlan_071", "https://user@www.youtube.com/watch?v=RfcPlan_071",
    "https://www.youtube.com:8443/watch?v=RfcPlan_071", "https://www.youtube.com/playlist?v=RfcPlan_071",
    "https://www.youtube.com/watch?v=RfcPlan_071&v=MorePlans01", "https://www.youtube.com/watch?v=RfcPlan%2F071",
    "https://youtu.be/RfcPlan_071/more", "https://youtu.be/RfcPlan_071%3Fprivate", "https://youtu.be/short",
    "https://vimeo.com/710000071/passwordhash", "https://vimeo.com/710000071?h=private", "https://vimeo.com/710000071%2Fhash",
    "https://player.vimeo.com/video/710000071", "https://vimeo.com/channels/710000071", "https://vimeo.com./710000071",
  ]) {
    assert.equal(provider(url), undefined, url);
    assert.equal(await loadPreview(url, new AbortController().signal), undefined, url);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("video previews ignore embeds, strip image queries and keep text for blocked hero reads", async t => {
  const signal = new AbortController().signal;
  const calls: string[] = [];
  let thumbnail = youtubeHero + "?track=synthetic#ignored";
  const data = { type: "video", title: " Sprint\nplan ", author_name: " RFC\u202e lab ",
    html: '<iframe src="https://example.test/player">', url: "https://example.test/track" };
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.signal, signal);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    if (url === youtubeApi || url === vimeoApi) return Response.json({ ...data, thumbnail_url: thumbnail });
    throw new TypeError("Thumbnail fetch failed");
  });
  const text = { title: "Sprint plan", description: "By RFC lab", image: undefined };
  assert.deepEqual(await loadPreview(youtube, signal), text);
  assert.deepEqual(calls.splice(0), [youtubeApi, youtubeHero]);
  thumbnail = vimeoHero + "?region=us";
  assert.deepEqual(await loadPreview(vimeo, signal), text);
  assert.deepEqual(calls.splice(0), [vimeoApi, vimeoHero]);

  for (const url of [vimeoHero, youtubeHero.replace("RfcPlan_071", "Different01"),
    youtubeHero.replace("i.ytimg.com", "i.ytimg.com.attacker.test"), youtubeHero.replace("https:", "http:"),
    youtubeHero.replace("i.ytimg.com", "i.ytimg.com:8080"), "https://127.0.0.1/", "https://user@" + youtubeHero.slice(8)]) {
    thumbnail = url;
    assert.deepEqual(await loadPreview(youtube, signal), text);
    assert.deepEqual(calls.splice(0), [youtubeApi]);
  }
  for (const url of [youtubeHero, "https://i.vimeocdn.com/video/71/extra", "https://i.vimeocdn.com/video/71.svg"]) {
    thumbnail = url;
    assert.deepEqual(await loadPreview(vimeo, signal), text);
    assert.deepEqual(calls.splice(0), [vimeoApi]);
  }
  fetch.mock.mockImplementation(async (url: string) => {
    assert.equal(url, vimeoApi);
    return Response.json({ type: "video", thumbnail_url: vimeoHero });
  });
  assert.equal(await loadPreview(vimeo, signal), undefined);
});

test("raster headers enforce format and decoded dimensions before decoding", () => {
  const png = new DataView(new ArrayBuffer(33));
  for (const [offset, value] of [[0, 0x89504e47], [4, 0x0d0a1a0a], [8, 13], [12, 0x49484452], [16, 480], [20, 270]]) {
    png.setUint32(offset, value);
  }
  assert.equal(boundedRaster(png, "image/png"), true);
  assert.equal(boundedRaster(png, "image/jpeg"), false);
  png.setUint32(20, 8192);
  assert.equal(boundedRaster(png, "image/png"), false);
  assert.equal(boundedRaster(new DataView(png.buffer, 0, 16), "image/png"), false);

  const jpeg = new DataView(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 2,
    0xff, 0xc2, 0, 8, 8, 1, 14, 1, 224, 1).buffer);
  assert.equal(boundedRaster(jpeg, "image/jpeg"), true);
  assert.equal(boundedRaster(jpeg, "image/svg+xml"), false);
  jpeg.setUint16(11, 3000);
  jpeg.setUint16(13, 3000);
  assert.equal(boundedRaster(jpeg, "image/jpeg"), false);
  jpeg.setUint16(8, 100);
  assert.equal(boundedRaster(jpeg, "image/jpeg"), false);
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
