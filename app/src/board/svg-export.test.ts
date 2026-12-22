import assert from "node:assert/strict";
import test from "node:test";
import { createBoard, validateBoard } from "./model.ts";
import { bounds } from "./geometry.ts";
import { imageId } from "./image-data.ts";
import { exportSvg } from "./svg-export.ts";

const board = validateBoard({ ...createBoard(), nodes: [
  { id: "a", type: "box", label: "A & B\n<start>", x: -180, y: -70, width: 100, height: 60, parentId: "inner" },
  { id: "b", type: "diamond", label: "OK?", x: 0, y: -70, width: 100, height: 60, parentId: "inner" },
  { id: "inner", type: "section", label: "Check", x: -200, y: -120, width: 320, height: 160, parentId: "outer" },
  { id: "outer", type: "section", label: "RFC", x: -220, y: -180, width: 360, height: 250 },
  { id: "c", type: "ellipse", label: "Elsewhere", x: 220, y: -70, width: 130, height: 60 },
], edges: [
  { id: "go", from: "a", fromSide: "right", to: "b", toSide: "left", route: "straight", label: "Go" },
  { id: "out", from: "b", fromSide: "right", to: "c", toSide: "left", route: "bent", label: "Exit" },
] });

test("nested frames keep absolute coordinates, paint order and only internal arrows", async () => {
  const svg = await exportSvg(board, "outer");
  assert.match(svg, /viewBox="-228 -188 376 266"/);
  assert.deepEqual(svg.match(/id="node-\w+"/g), ['id="node-outer"', 'id="node-inner"', 'id="node-a"', 'id="node-b"']);
  assert.match(svg, /<polygon points="50,-70 100,-40 50,-10 0,-40"/);
  assert.match(svg, /id="edge-go" d="M -80 -40 L 0 -40".*marker-end="url\(#arrow\)"/);
  assert.match(svg, /A &amp; B.*<tspan x="-130" y="[^"]+">.*&lt;start&gt;/);
  assert.doesNotMatch(svg, /Elsewhere|Exit|edge-out/);
  const all = await exportSvg(board);
  assert.match(all, /<ellipse cx="285" cy="-40"/);
  assert.match(all, /id="edge-out"/);
  assert.match(all, /id="edge-go"/);
});

test("external bends and edge labels extend the section viewport", async () => {
  const edge = { ...board.edges[0], route: "bent" as const, fromSide: "bottom" as const, toSide: "bottom" as const, label: "Retry", fontSize: 40 };
  const svg = await exportSvg({ ...board, edges: [edge] }, "inner");
  assert.match(svg, /V 22 H 50/);
  assert.match(svg, /viewBox="-208 -128 336 187"/);
});

test("unsafe IDs, XML, fills and credential links never become active content", async () => {
  const node = { ...board.nodes[0], width: 260, parentId: undefined, id: 'x" onload="alert(1)', fill: "url(https://private)",
    label: "<script>\u0000😀\nhttps://user:pass@example.org/?token=secret", typeface: "Technical" as const };
  const svg = await exportSvg({ ...board, nodes: [node], edges: [] });
  assert.doesNotMatch(svg, /<script|\x00| onload=|private|pass|secret/);
  assert.match(svg, /&lt;script&gt;�😀/);
  assert.match(svg, /IBM Plex Mono, monospace/);
});

test("rich labels retain mixed styles but neither link targets nor split credentials", async () => {
  const node = { ...board.nodes[0], parentId: undefined, label: "Get key", runs: [
    { text: "Get ", marks: ["Bold"] }, { text: "key", code: true, fontSize: 18, href: "https://example.org/?token=private" },
  ] };
  const svg = await exportSvg(validateBoard({ ...board, nodes: [node], edges: [] }));
  assert.match(svg, /font-weight="700"[^>]*>Get <\/tspan><tspan font-family="IBM Plex Mono, monospace" font-size="18"[^>]*>key</);
  assert.doesNotMatch(svg, /https:|private|href=/);
  const split = { ...node, label: "https://host/?secret", runs: [{ text: "htt" }, { text: "ps://host/?secret" }] };
  const redacted = await exportSvg(validateBoard({ ...board, nodes: [split], edges: [] }));
  assert.match(redacted, />\[link\]</);
  assert.doesNotMatch(redacted, /secret/);
});

test("empty frames are drawable, empty boards and invalid selections reject", async () => {
  const svg = await exportSvg({ ...board, nodes: [board.nodes[3]], edges: [] }, "outer");
  assert.match(svg, />RFC<\/tspan>/);
  await assert.rejects(exportSvg(createBoard()), /empty/);
  for (const id of ["missing", "", "a"]) await assert.rejects(exportSvg(board, id), /Unknown section/);
});

test("framed images draw their card inside the viewport and never clip against a flush section", async t => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const assetId = await imageId(new Uint8Array(png).buffer);
  // Just enough IndexedDB to read one stored image.
  const db = { close() {}, transaction() {
    const tx = { oncomplete: () => {}, objectStore: () => ({ get: () => ({ result: new Blob([png]) }) }) };
    queueMicrotask(() => tx.oncomplete());
    return tx;
  } };
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { open() {
    const request = { result: db, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  } } });
  t.after(() => { Reflect.deleteProperty(globalThis, "indexedDB"); });

  const image = { id: "photo", type: "image" as const, assetId, label: "", x: 0, y: 0, width: 400, height: 200, parentId: "refs" };
  const section = { id: "refs", type: "section" as const, label: "Refs", x: 0, y: 0, width: 400, height: 200 };
  const from = { id: "in", type: "box" as const, label: "", x: -200, y: 60, width: 80, height: 80, parentId: "refs" };
  const edge = { id: "e", from: "in", to: "photo", fromSide: "right" as const, toSide: "left" as const, route: "straight" as const, label: "" };
  const make = (framed?: true) => validateBoard({ ...createBoard(), nodes: [section, { ...image, framed }], edges: [] });
  const picture = '<image x="0" y="0" width="400" height="200"';

  const plain = await exportSvg(make(), "refs");
  assert.match(plain, /viewBox="-8 -8 416 216"/);
  assert.doesNotMatch(plain, /clipPath/);
  // 5.5% of 200 is an 11-unit mat, plus the same 8-unit margin.
  for (const id of ["refs", undefined]) {
    const svg = await exportSvg(make(true), id);
    assert.match(svg, /viewBox="-19 -19 438 238"/);
    assert.match(svg, /<rect x="-10.5" y="-10.5" width="421" height="221" rx="[\d.]+" fill="#fff" stroke="#d3dae0"/);
    assert.ok(plain.includes(picture) && svg.includes(picture));
    assert.equal(svg.match(/base64,[^"]+/)![0], plain.match(/base64,[^"]+/)![0]);
  }
  const linked = await exportSvg(validateBoard({ ...make(true), nodes: [section, { ...image, framed: true }, from], edges: [edge] }), "refs");
  assert.match(linked, new RegExp(`id="edge-e" d="M -120 100 L ${bounds({ ...image, framed: true }).x} 100"`));
});
