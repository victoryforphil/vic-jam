// A synthetic desktop: the built app with a stand-in for the native commands and the paired browser. Nothing here
// opens a browser window, reaches the network or uses an account.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { boardId, seedDevice, syntheticLibrary } from "./documents-fixture.mjs";

function crc(bytes) {
  let value = ~0;
  for (const byte of bytes) { value ^= byte; for (let i = 0; i < 8; i++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1; }
  const out = Buffer.alloc(4);
  out.writeUInt32BE(~value >>> 0);
  return out;
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, body, crc(body)]);
}
/** A plain gradient, so a picture is recognizable in a screenshot and is nobody's drawing. */
export function syntheticPng(width = 160, height = 100) {
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.from([0]),
    Buffer.from(Array.from({ length: width }, (_, x) => [60 + x, 120 + y, 210]).flat())])));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

export const site = "https://jam.victoryfor.dev";
export const picture = syntheticPng();
export const pictureId = createHash("sha256").update(picture).digest("hex");

/** What the native app and the signed-in browser would do, and a log of everything the app asked them for. */
export function syntheticDesktop(library = syntheticLibrary()) {
  const drawing = library.boards.get(boardId(1));
  // A new list, because every library shares the fixture's drawings.
  drawing.nodes = [...drawing.nodes, { id: "photo", type: "image", assetId: pictureId, label: "Bench photo", x: 0, y: 320, width: 320, height: 200 }];
  const desktop = {
    library, status: "", account: "a".repeat(64), offline: false, commands: [], requests: [], beats: [], peers: [],
    images: new Map([[pictureId, picture]]),
    connect() { desktop.status = site; },
    drop() { desktop.status = "expired"; },
    call(command, args) {
      if (command !== "sharing_status" && command !== "sharing_request") desktop.commands.push(command);
      if (command === "sharing_status") return desktop.status;
      if (command === "start_sharing") { desktop.status = "waiting"; return "49152-0123456789ab"; }
      if (command === "stop_sharing") { desktop.status = ""; return null; }
      if (command === "documents_link") return site + "/documents";
      if (command !== "sharing_request") return null;
      if (desktop.status !== site) throw new Error("Sharing disconnected. Sign in again.");
      const request = JSON.parse(args.body);
      if (request.path === "/api/desktop-session") return json({ account: desktop.account });
      if (request.path.endsWith("/presence")) {
        const beat = JSON.parse(request.body), board = library.boards.get(request.path.split("/")[3]);
        desktop.beats.push(beat);
        return desktop.offline ? JSON.stringify({ status: 0, body: "" }) : json({ revision: board.revision, self: { color: 0 }, peers: desktop.peers });
      }
      desktop.requests.push(`${request.method} ${request.path}`);
      return desktop.offline ? JSON.stringify({ status: 0, body: "" }) : answer(desktop, request);
    },
  };
  return desktop;
}

const json = (body, status = 200) => JSON.stringify({ status, body: JSON.stringify(body), type: "application/json" });

function answer({ library, images, account }, { method, path, body }) {
  const url = new URL(path, site), data = body && !path.includes("/images/") ? JSON.parse(body) : undefined;
  const mine = account === "a".repeat(64) ? library.entries : [];
  const [, id, asset] = path.match(/^\/api\/boards\/([^/]+)\/edit(?:\/images\/(.+))?$/) ?? [];
  if (asset) {
    if (method === "PUT") { images.set(asset, Buffer.from(body, "base64")); return json({}, 201); }
    const image = images.get(asset);
    return image ? JSON.stringify({ status: 200, body: image.toString("base64"), type: "image/png" }) : json({ error: "Missing" }, 404);
  }
  if (id) {
    const saved = library.boards.get(id), entry = library.entries.find(row => row.id === id);
    if (method === "POST") { library.boards.set(id, data.board); return json({ board: data.board }, 201); }
    if (!saved) return json({ error: "Not found" }, 404);
    if (method === "PUT") {
      if (data.baseRevision !== saved.revision) return json({ error: "Conflict" }, 409);
      library.boards.set(id, data.board);
      if (entry) Object.assign(entry, { title: data.board.title, revision: data.board.revision, editedAt: Date.now() });
      return json({ board: data.board });
    }
    return json({ board: saved });
  }
  if (url.pathname === "/api/library") {
    const query = (url.searchParams.get("q") ?? "").toLowerCase();
    const found = mine.filter(row => row.title.toLowerCase().includes(query)).sort((a, b) => b.openedAt - a.openedAt);
    return json({ libraryId: "library-" + account[0], entries: found.slice(0, 50), total: found.length, serverTime: Date.now() });
  }
  if (path === "/api/library/refresh") {
    return json({ rows: data.ids.map(id => library.deleted.has(id) ? { id, state: "deleted" } : { ...mine.find(row => row.id === id), state: "ok", canDelete: true }) });
  }
  if (path === "/api/library/entries") {
    const board = library.boards.get(data.id);
    let entry = mine.find(row => row.id === data.id);
    if (!entry) mine.push(entry = { id: board.id, title: board.title, revision: board.revision, openedAt: 0, editedAt: Date.now() });
    entry.openedAt = Date.now();
    return json({ outcome: "present", entry });
  }
  const row = mine.find(item => path.includes(item.id));
  if (path.endsWith("/title") && row) {
    const board = library.boards.get(row.id);
    Object.assign(board, { title: data.title, revision: board.revision + 1 });
    Object.assign(row, { title: board.title, revision: board.revision, editedAt: Date.now() });
    return json({ title: row.title, revision: row.revision, editedAt: row.editedAt });
  }
  return json({ error: "Not found" }, 404);
}

/** Makes the page believe it is the packaged app. Any request it sends itself is refused and recorded. */
export async function installDesktop(context, desktop) {
  desktop.direct = [];
  await seedDevice(context);
  await context.route("**/api/**", route => { desktop.direct.push(route.request().url()); return route.abort(); });
  await context.exposeFunction("syntheticNative", (command, args) => {
    try { return { value: desktop.call(command, args) }; } catch (error) { return { error: error.message }; }
  });
  await context.addInitScript(() => {
    globalThis.isTauri = true;
    window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
      const { value, error } = await window.syntheticNative(command, args instanceof ArrayBuffer ? {} : args);
      if (error) throw error;
      return value;
    } };
  });
}
