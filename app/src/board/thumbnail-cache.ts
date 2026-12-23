// In-memory previews for the Documents gallery. Nothing here is written to storage or sent anywhere.
// Entries are keyed by the library ID, board ID and revision, so another account, or a newer revision, never
// reuses a picture. The whole cache is cleared on sign-out, when the library changes, and when Documents closes.
export type Thumbnail =
  | { state: "loading" }
  | { state: "ready"; url: string }
  | { state: "empty" }
  | { state: "failed" };

type Job = { key: string; run: (signal: AbortSignal) => Promise<Blob | undefined>; controller: AbortController; users: number };

export function thumbnailCache(options: {
  concurrency?: number;
  capacity?: number;
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
} = {}) {
  const concurrency = options.concurrency ?? 2;
  const capacity = options.capacity ?? 48;
  const createUrl = options.createUrl ?? (blob => URL.createObjectURL(blob));
  const revokeUrl = options.revokeUrl ?? (url => URL.revokeObjectURL(url));
  // Map order is recency: the first ready entry is the one to evict.
  const entries = new Map<string, Thumbnail>();
  const jobs = new Map<string, Job>();
  const waiting: Job[] = [];
  let running = 0;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };

  function drop(key: string) {
    const entry = entries.get(key);
    if (entry?.state === "ready") revokeUrl(entry.url);
    entries.delete(key);
  }

  function trim() {
    let ready = [...entries].filter(([, entry]) => entry.state === "ready");
    while (ready.length > capacity) {
      drop(ready[0][0]);
      ready = ready.slice(1);
    }
  }

  async function start(job: Job) {
    running++;
    // After clear() or a release, a newer job may own this key. Only the current job may touch its entry.
    const current = () => jobs.get(job.key) === job;
    try {
      const blob = await job.run(job.controller.signal);
      if (!current()) return;
      if (!blob) entries.set(job.key, { state: "empty" });
      else entries.set(job.key, { state: "ready", url: createUrl(blob) });
    } catch {
      if (current()) entries.set(job.key, { state: "failed" });
    } finally {
      running--;
      if (current()) jobs.delete(job.key);
      trim();
      notify();
      pump();
    }
  }

  function pump() {
    while (running < concurrency && waiting.length) void start(waiting.shift()!);
  }

  return {
    get(key: string): Thumbnail | undefined {
      const entry = entries.get(key);
      // Reading refreshes recency, but keeps the same object so React sees no change.
      if (entry?.state === "ready") { entries.delete(key); entries.set(key, entry); }
      return entry;
    },
    // Asks for a preview. The returned function withdraws the request: queued work is dropped and running work
    // is aborted once nobody wants it, which is how a card scrolled out of view stops costing anything.
    request(key: string, run: Job["run"]): () => void {
      const existing = entries.get(key);
      if (existing && existing.state !== "loading") return () => {};
      let job = jobs.get(key);
      if (!job) {
        job = { key, run, controller: new AbortController(), users: 0 };
        jobs.set(key, job);
        entries.set(key, { state: "loading" });
        waiting.push(job);
        notify();
      }
      job.users++;
      const mine = job;
      let released = false;
      queueMicrotask(pump);
      return () => {
        if (released) return;
        released = true;
        if (--mine.users > 0) return;
        const queued = waiting.indexOf(mine);
        if (queued >= 0) {
          waiting.splice(queued, 1);
          jobs.delete(key);
          entries.delete(key);
          notify();
        } else if (jobs.get(key) === mine) {
          // Let go at once, so asking again starts a fresh job instead of joining one that is being cancelled.
          mine.controller.abort();
          jobs.delete(key);
          entries.delete(key);
          notify();
        }
      };
    },
    // Failed previews may be tried again, for example after the connection returns.
    retryFailed() {
      for (const [key, entry] of [...entries]) if (entry.state === "failed") entries.delete(key);
      notify();
    },
    /** Forgets every revision of one drawing, or everything seen under one library. */
    forget(scope: string, id?: string) {
      const prefix = id === undefined ? `${scope}:` : `${scope}:${id}:`;
      for (const [key, job] of [...jobs]) {
        if (!key.startsWith(prefix)) continue;
        job.controller.abort();
        jobs.delete(key);
        if (waiting.includes(job)) waiting.splice(waiting.indexOf(job), 1);
      }
      for (const key of [...entries.keys()]) if (key.startsWith(prefix)) drop(key);
      notify();
    },
    clear() {
      for (const job of jobs.values()) job.controller.abort();
      waiting.length = 0;
      for (const key of [...entries.keys()]) drop(key);
      jobs.clear();
      notify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    size: () => entries.size,
  };
}

export type ThumbnailCache = ReturnType<typeof thumbnailCache>;

export const thumbnailKey = (scope: string, id: string, revision: number | null) => `${scope}:${id}:${revision ?? "?"}`;
