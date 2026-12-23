import { applyBatch, validateBoard } from "../../app/src/board/model.ts";
import { libraryLimits, librarySorts, foldQuery, type LibrarySort } from "../../app/src/board/library-model.ts";
import { webBoardId } from "../../app/src/board/web-board-path.ts";
import { digest, siteIdentity, type AuthSettings } from "./auth.ts";
import { payload, safeBoardId } from "./http.ts";
import type { Observed } from "./user-library.ts";

type Bindings = Env & AuthSettings;
const prefix = "/api/library";
const decoder = new TextDecoder("utf-8", { fatal: true });

async function json(request: Request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return undefined;
  const bytes = await payload(request, 16 * 1024);
  if (!bytes) return undefined;
  try {
    const value = JSON.parse(decoder.decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

// My documents: a per-person list of pointers to link boards. The caller's identity comes only from the
// verified Cloudflare Access assertion; query, body, cookies and Cf-Access-* identity headers are never read.
export async function handleLibrary(request: Request, env: Bindings, url: URL, headers: Headers) {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  const reply = (data: object, status = 200) => Response.json(data, { status, headers });
  const fail = (error: string, status: number, more: object = {}) => reply({ error, ...more }, status);

  if (!env.LIBRARIES) return fail("My documents is unavailable.", 503);
  const identity = await siteIdentity(request, env);
  if (!identity) return fail("Sign in to use My documents.", 403);

  const mutates = request.method !== "GET";
  if (mutates) {
    const origin = request.headers.get("Origin");
    const local = origin && headers.get("Access-Control-Allow-Origin") === origin;
    if (origin !== url.origin && !local) return fail("Origin denied.", 403);
  }

  const principal = await digest(identity);
  const library = env.LIBRARIES.getByName(principal);
  const access = { identity: principal };
  const route = url.pathname.slice(prefix.length);

  // The board room alone decides who can open a board. A pointer only caches what the room reports.
  // "deleted" is its own answer: the board existed and its creator deleted it.
  async function observe(id: string): Promise<(Observed & { canDelete: boolean }) | "deleted" | undefined> {
    const seen = await env.BOARDS.getByName(id).summary(access);
    if (seen.status === 410) return "deleted";
    return seen.status === 200
      ? { title: seen.title, revision: seen.revision, updatedAt: seen.updatedAt, canDelete: seen.canDelete } : undefined;
  }

  try {
    if (route === "" || route === "/") {
      if (request.method !== "GET") return fail("Method not allowed.", 405);
      const sort = url.searchParams.get("sort") ?? "opened";
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const query = url.searchParams.get("q") ?? "";
      if (!librarySorts.includes(sort as LibrarySort) || !Number.isSafeInteger(offset) || offset < 0 ||
          query.length > libraryLimits.query * 4) return fail("Invalid library request.", 400);
      return reply(await library.list({ sort: sort as LibrarySort, query: foldQuery(query), offset }));
    }

    if (route === "/entries" && request.method === "POST") {
      const body = await json(request);
      if (typeof body?.id !== "string" || !webBoardId.test(body.id)) return fail("Expected a cloud board ID.", 400);
      const seen = await observe(body.id);
      if (seen === "deleted") return fail("This drawing was deleted by its creator.", 410, { deleted: true });
      if (!seen) return fail("That board wasn’t found, or this account can’t edit it.", 404);
      const outcome = await library.add(body.id, seen);
      if (outcome === "full") return fail(`My documents holds ${libraryLimits.entries} boards. Remove some to add more.`, 409, { outcome });
      return reply({ outcome, entry: { id: body.id, title: seen.title, revision: seen.revision, editedAt: seen.updatedAt, canDelete: seen.canDelete } },
        outcome === "added" ? 201 : 200);
    }

    if (route === "/refresh" && request.method === "POST") {
      const body = await json(request);
      const ids = body?.ids;
      if (!Array.isArray(ids) || ids.length > libraryLimits.page || ids.some(id => typeof id !== "string" || !webBoardId.test(id))) {
        return fail("Expected up to 50 cloud board IDs.", 400);
      }
      const rows = await Promise.all([...new Set(ids as string[])].map(async id => {
        if (!await library.has(id)) return { id, state: "unlisted" as const };
        try {
          const seen = await observe(id);
          if (seen === "deleted") return { id, state: "deleted" as const };
          if (!seen) return { id, state: "unavailable" as const };
          await library.refresh(id, seen);
          return { id, state: "ok" as const, title: seen.title, revision: seen.revision, editedAt: seen.updatedAt,
            canDelete: seen.canDelete };
        } catch {
          return { id, state: "stale" as const };
        }
      }));
      return reply({ rows });
    }

    if (route === "/import" && request.method === "POST") {
      const body = await json(request);
      const ids = body?.ids;
      if (!Array.isArray(ids) || ids.length > libraryLimits.batch || ids.some(id => typeof id !== "string" || !webBoardId.test(id))) {
        return fail(`Expected up to ${libraryLimits.batch} cloud board IDs.`, 400);
      }
      // Only counts come back, so this can't be used to probe which IDs exist.
      const count = { added: 0, present: 0, removed: 0, skipped: 0, full: 0 };
      const now = Date.now();
      const unique = [...new Set(ids as string[])];
      for (const [index, id] of unique.entries()) {
        const seen = await observe(id).catch(() => undefined);
        if (!seen || seen === "deleted") { count.skipped++; continue; }
        const outcome = await library.add(id, seen, now - index, { restore: false, touch: false });
        if (outcome === "added") count.added++;
        else if (outcome === "present") count.present++;
        else if (outcome === "removed") count.removed++;
        else if (outcome === "full") count.full++;
      }
      return reply(count);
    }

    const entry = /^\/entries\/([A-Za-z0-9_-]{1,128})(\/restore|\/title)?$/.exec(route);
    if (entry) {
      const [, id, action] = entry;
      if (!webBoardId.test(id)) return fail("Expected a cloud board ID.", 400);
      if (!action && request.method === "DELETE") {
        await library.remove(id);
        return reply({ removed: true });
      }
      if (action === "/restore" && request.method === "POST") {
        const outcome = await library.restore(id);
        if (outcome === "missing") return fail("That board isn’t in My documents.", 404);
        if (outcome === "full") return fail(`My documents holds ${libraryLimits.entries} boards. Remove some to add more.`, 409, { outcome });
        return reply({ outcome });
      }
      if (action === "/title" && request.method === "PUT") {
        const body = await json(request);
        const title = typeof body?.title === "string" ? body.title.trim() : "";
        const base = body?.baseRevision;
        const requestId = body?.requestId;
        if (!title || title.length > libraryLimits.title || !Number.isSafeInteger(base) || (base as number) < 0 ||
            typeof requestId !== "string" || !safeBoardId.test(requestId)) {
          return fail(`Enter a title of 1 to ${libraryLimits.title} characters.`, 400);
        }
        if (!await library.has(id)) return fail("That board isn’t in My documents.", 404);
        const room = env.BOARDS.getByName(id);
        const current = await room.read(access);
        if (current.status === 410) return fail("This drawing was deleted by its creator.", 410, { deleted: true });
        if (!("board" in current)) return fail("That board wasn’t found, or this account can’t edit it.", 404);
        if (current.board.revision !== base) {
          return fail("This document changed since the list loaded. Review the current title and try again.", 409,
            { revision: current.board.revision, title: current.board.title });
        }
        if (current.board.title === title) {
          const seen = await observe(id);
          return reply({ title, revision: current.board.revision, editedAt: seen && seen !== "deleted" ? seen.updatedAt : null });
        }
        const next = validateBoard(applyBatch(current.board, { baseRevision: current.board.revision, edits: [{ type: "title", title }] }));
        const saved = await room.save(access, next, current.board.revision, requestId,
          await digest(JSON.stringify({ board: next, baseRevision: current.board.revision })));
        if (saved.status === 410) return fail("This drawing was deleted by its creator.", 410, { deleted: true });
        if (!("board" in saved)) {
          const latest = saved.status === 409 ? await room.read(access) : undefined;
          return fail(saved.status === 409
            ? "This document changed while renaming. Review the current title and try again."
            : "Couldn’t rename this document.", saved.status === 409 ? 409 : 403,
          latest && "board" in latest ? { revision: latest.board.revision, title: latest.board.title } : {});
        }
        const seen = await observe(id);
        if (seen && seen !== "deleted") await library.refresh(id, seen);
        return reply({ title: saved.board.title, revision: saved.board.revision, editedAt: seen && seen !== "deleted" ? seen.updatedAt : null });
      }
    }
    return fail("Unknown library route.", 404);
  } catch {
    return fail("My documents is unavailable. Your boards and local drafts are unchanged.", 503);
  }
}
