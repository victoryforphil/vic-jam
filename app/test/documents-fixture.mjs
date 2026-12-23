// A synthetic My documents library. Every request is answered inside the test browser, so no account, Worker or
// saved drawing is involved.
const minute = 60_000, hour = 60 * minute, day = 24 * hour;
export const boardId = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const node = (id, type, label, x, y, width, height, fill, extra) => ({ id, type, label, x, y, width, height, ...(fill && { fill }), ...extra });
const edge = (from, to, fromSide = "right", toSide = "left", label = "") =>
  ({ id: `${from}-${to}`, from, to, fromSide, toSide, route: fromSide === "right" && toSide === "left" ? "bent" : "straight", label });
const board = (id, title, nodes = [], edges = [], revision = 4) => ({ formatVersion: 1, id, title, revision, nodes, edges });
const [blue, green, yellow, red, violet] = ["#cfe3ff", "#cdeed6", "#ffedb0", "#ffd4d0", "#e2d9ff"];

const drawings = [
  ["Telemetry ingest path", [
    node("s", "section", "Ingest", -40, -70, 760, 330),
    node("a", "box", "Gateway", 0, 50, 160, 90, blue, { parentId: "s" }), node("b", "diamond", "Valid?", 250, 30, 170, 130, yellow, { parentId: "s" }),
    node("c", "box", "Worker", 510, 0, 160, 80, green, { parentId: "s" }), node("d", "box", "Dead letters", 510, 140, 160, 80, red, { parentId: "s" }),
  ], [edge("a", "b"), edge("b", "c"), edge("b", "d")]],
  ["Retry states", [
    node("a", "ellipse", "Pending", 0, 90, 170, 100, yellow), node("b", "ellipse", "Saved", 300, 0, 170, 100, green), node("c", "ellipse", "Failed", 300, 180, 170, 100, red),
  ], [edge("a", "b"), edge("a", "c")]],
  ["Checkout service map", [
    node("web", "box", "Web app", 0, 0, 150, 70, blue), node("ios", "box", "Phone app", 0, 130, 150, 70, blue), node("api", "box", "Public API", 240, 65, 150, 70, violet),
    node("cart", "box", "Cart", 480, -40, 150, 70, green), node("pay", "box", "Payments", 480, 65, 150, 70, green), node("mail", "box", "Receipts", 480, 170, 150, 70, green),
    node("db", "ellipse", "Orders", 720, 55, 150, 90, yellow),
  ], [edge("web", "api"), edge("ios", "api"), edge("api", "cart"), edge("api", "pay"), edge("api", "mail"), edge("cart", "db"), edge("pay", "db"), edge("mail", "db")]],
  ["Storage decision", [
    node("q", "diamond", "Shared?", 170, 0, 190, 120, yellow), node("l", "box", "Keep on device", 0, 200, 180, 80), node("r", "diamond", "Large?", 330, 180, 170, 120, yellow),
    node("x", "box", "Object store", 200, 370, 170, 80, blue), node("y", "box", "Database", 460, 370, 170, 80, green),
  ], [edge("q", "l", "bottom", "top", "no"), edge("q", "r", "bottom", "top", "yes"), edge("r", "x", "bottom", "top", "yes"), edge("r", "y", "bottom", "top", "no")]],
  ["Release timeline for the second quarter field trial", ["Plan", "Build", "Bench", "Field", "Review", "Ship"].map((label, i) =>
    node(`t${i}`, "box", label, i * 190, (i % 2) * 90, 140, 70, [blue, violet, yellow, yellow, red, green][i])),
  Array.from({ length: 5 }, (_, i) => edge(`t${i}`, `t${i + 1}`))],
  ["Bench results", [
    node("t", "table", "Bench results", 0, 0, 480, 240, undefined, { header: true, cells: [["Run", "Load", "Result"], ["A1", "40 %", "Pass"], ["A2", "80 %", "Pass"], ["B1", "120 %", "Retest"]] }),
    node("n", "box", "Retest B1 before the review", 540, 70, 200, 100, yellow),
  ], []],
  ["Blank page", [], []],
  ["Review checklist", ["Read", "Comment", "Approve"].map((label, i) => node(`r${i}`, "box", label, i * 230, 0, 170, 100, i === 2 ? green : undefined)),
    [edge("r0", "r1"), edge("r1", "r2")]],
  ["Old rollout plan", [node("a", "box", "Gone", 0, 0, 160, 80)], []],
];

export function syntheticLibrary({ now = Date.now(), extra = 0 } = {}) {
  const boards = new Map(drawings.map(([title, nodes, edges], i) => [boardId(i + 1), board(boardId(i + 1), title, nodes, edges)]));
  for (let i = 0; i < extra; i++) boards.set(boardId(100 + i), board(boardId(100 + i), `Study ${i + 1}`, drawings[i % 6][1], drawings[i % 6][2]));
  const ages = [4 * minute, 50 * minute, 3 * hour, 7 * hour, day, 2 * day, 3 * day, 12 * day, 40 * day];
  const entries = [...boards.values()].map(({ id, title, revision }, i) =>
    ({ id, title, revision, openedAt: now - (ages[i] ?? (50 + i) * day), editedAt: now - (ages[i] ?? (50 + i) * day) * 2 }));
  // The last drawing was deleted by the person who made it. One more belongs to someone else.
  return { boards, entries, removed: new Map(), deleted: new Set([boardId(9)]), others: new Set([boardId(8)]), failing: undefined, calls: [] };
}

const orders = { opened: (a, b) => b.openedAt - a.openedAt, edited: (a, b) => b.editedAt - a.editedAt, title: (a, b) => a.title.localeCompare(b.title) };

/** Answers the library and board routes for a page or browser context. */
export async function serveLibrary(target, library) {
  await target.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    const body = request.postData() ? request.postDataJSON() : undefined;
    const json = (value, status = 200) => route.fulfill({ status, json: value });
    library.calls.push(`${method} ${path}`);
    if (library.failing && path.startsWith("/api/library")) return library.failing === "offline" ? route.abort() : json({ error: "Forbidden" }, 403);
    const [, id, action] = path.match(/^\/api\/(?:boards|library\/entries)\/([^/]+)\/?(.*)$/) ?? [];
    const entry = library.entries.find(row => row.id === id);
    if (path.startsWith("/api/boards/")) {
      const saved = library.boards.get(id);
      if (!saved || library.deleted.has(id)) return json({ error: "Deleted", deleted: true }, 410);
      if (method === "DELETE") {
        library.deleted.add(id);
        library.entries = library.entries.filter(row => row !== entry);
        return json({ deleted: true });
      }
      return json({ board: saved });
    }
    if (path === "/api/library") {
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase(), offset = Number(url.searchParams.get("offset"));
      const all = library.entries.filter(row => row.title.toLowerCase().includes(query)).sort(orders[url.searchParams.get("sort")]);
      return json({ libraryId: "synthetic-library", entries: all.slice(offset, offset + 50), total: all.length, serverTime: Date.now(),
        ...(offset + 50 < all.length && { nextOffset: offset + 50 }) });
    }
    if (path === "/api/library/refresh") return json({ rows: body.ids.map(id => library.deleted.has(id) ? { id, state: "deleted" }
      : { ...library.entries.find(row => row.id === id), state: "ok", canDelete: !library.others.has(id) }) });
    if (action === "title") {
      Object.assign(entry, { title: body.title, revision: entry.revision + 1, editedAt: Date.now() });
      return json({ title: entry.title, revision: entry.revision, editedAt: entry.editedAt });
    }
    if (action === "restore") {
      library.entries.push(library.removed.get(id));
      return json({ outcome: "restored" });
    }
    if (method === "DELETE") {
      library.removed.set(id, entry);
      library.entries = library.entries.filter(row => row !== entry);
      return json({ removed: true });
    }
    return json({ error: "Not found" }, 404);
  });
}

/** Two local drafts, one hidden draft and one unsynced recovery copy. Runs before the app reads storage. */
export async function seedDevice(target) {
  const local = [
    { ...board("draft-a", "Antenna placement sketch", ...drawings[3].slice(1), 12) },
    { ...board("draft-b", "", ...drawings[7].slice(1), 3) },
    { ...board("draft-c", "Parked idea", ...drawings[1].slice(1), 2) },
  ];
  await target.addInitScript(({ local, recovery }) => {
    if (localStorage.getItem("vic-jam:drafts:v1")) return;
    localStorage.setItem("vic-jam:drafts:v1", JSON.stringify(local.map(board => board.id)));
    for (const board of local) localStorage.setItem("vic-jam:board:" + board.id, JSON.stringify(board));
    localStorage.setItem("vic-jam:recent-removed:local:draft-c", "1");
    localStorage.setItem("vic-jam:web-outbox:synthetic", JSON.stringify({ board: recovery, baseRevision: 4 }));
  }, { local, recovery: board(boardId(2), "Retry states", ...drawings[1].slice(1), 5) });
}
