import type { Change, CommentRequest, Conversation, Delta } from "./comments.ts";

type Snapshot = {
  /** Oldest first. */
  conversations: readonly Conversation[];
  /** Threads with something new from someone else. */
  unread: ReadonlySet<string>;
  /** Reading failed. What is shown can be out of date. */
  failed: boolean;
  /** The room answered at least once, so an empty list means there are no comments. */
  ready: boolean;
};
/** How many comments of each thread this profile has seen. Numbers only, never text. */
export type SeenStorage = { read: () => Record<string, number>; write: (seen: Record<string, number>) => void };

/**
 * The conversations of one open board. A presence beat reports the newest version, and only a newer one causes a
 * request, which returns just the changes. It shares nothing with saving: a failure here waits and tries again.
 */
export function commentStore({ send, seen: storage }: {
  send: (request: CommentRequest, signal?: AbortSignal) => Promise<Delta>;
  seen: SeenStorage;
}) {
  const threads = new Map<string, Conversation>();
  const listeners = new Set<() => void>();
  let seen = storage.read();
  let state: Snapshot = { conversations: [], unread: new Set(), failed: false, ready: false };
  let version = 0, wanted = 0, failures = 0, retryAt = 0;
  let reading: AbortController | undefined;

  function show(failed = state.failed, ready = state.ready) {
    const conversations = [...threads.values()].filter(thread => thread.comments.length)
      .sort((a, b) => a.comments[0].time - b.comments[0].time || (a.id < b.id ? -1 : 1));
    const unread = new Set(conversations.filter(({ id, comments }) => comments.slice(seen[id] ?? 0).some(comment => !comment.mine)).map(({ id }) => id));
    state = { conversations, unread, failed, ready };
    for (const listener of listeners) listener();
  }

  // Answers can overlap or arrive out of order. Each thread keeps its newest state, and a comment is added once.
  function merge(delta: Delta) {
    for (const thread of delta.threads) {
      const known = threads.get(thread.id);
      if (!known || thread.version >= known.version) threads.set(thread.id, { ...thread, comments: known?.comments ?? [] });
    }
    for (const comment of delta.comments) {
      const thread = threads.get(comment.thread);
      if (thread && !thread.comments.some(({ id }) => id === comment.id)) {
        threads.set(thread.id, { ...thread, comments: [...thread.comments, comment] });
      }
    }
    version = Math.max(version, delta.version);
    if (delta.more) wanted = Math.max(wanted, version + 1);
  }

  async function read() {
    if (reading) return;
    const current = reading = new AbortController();
    try {
      let more = true;
      while (more) {
        const delta = await send({ op: "read", since: version }, current.signal);
        if (reading !== current) return;
        merge(delta);
        ({ more } = delta);
      }
      // The room answered for everything it has, whatever an older beat promised.
      wanted = version;
      failures = 0;
      show(false, true);
    } catch {
      if (reading !== current) return;
      retryAt = Date.now() + Math.min(30_000, 2000 * 2 ** failures++);
      if (!state.failed) show(true);
    }
    reading = undefined;
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** A beat reported the newest version. It never waits for the answer. */
    noticed(newest: number) {
      wanted = Math.max(wanted, newest);
      if (!newest && !state.ready) show(false, true);
      if (wanted > version && Date.now() >= retryAt) void read();
    },
    /** The person asked, so this doesn't wait for a retry. */
    refresh: () => read(),
    /** Sends one step. Repeating it with the same IDs after a lost answer is safe. */
    async change(step: Change) {
      const delta = await send({ ...step, since: version });
      merge(delta);
      show();
      if (delta.more) void read();
    },
    /** The person has this thread open and in view. */
    see(id: string) {
      const count = threads.get(id)?.comments.length ?? 0;
      if ((seen[id] ?? 0) >= count) return;
      // Another tab of this profile can have seen other threads since.
      seen = { ...seen, ...storage.read(), [id]: count };
      storage.write(seen);
      show();
    },
    stop() {
      reading?.abort();
      reading = undefined;
    },
  };
}

export type CommentStore = ReturnType<typeof commentStore>;

const seenKey = "vic-jam:comments-seen:v1";
const boardLimit = 100;

/** Boards opened longest ago drop out first. */
export function seenStorage(board: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): SeenStorage {
  function all(): [string, Record<string, number>][] {
    try {
      const rows: unknown = JSON.parse(storage.getItem(seenKey) ?? "[]");
      return Array.isArray(rows) ? rows.filter(row => Array.isArray(row) && typeof row[0] === "string" && row[1] && typeof row[1] === "object") : [];
    } catch {
      return [];
    }
  }
  return {
    read: () => all().find(([id]) => id === board)?.[1] ?? {},
    write(seen) {
      try {
        storage.setItem(seenKey, JSON.stringify([[board, seen], ...all().filter(([id]) => id !== board)].slice(0, boardLimit)));
      } catch { /* The dots come back after a reload. */ }
    },
  };
}
