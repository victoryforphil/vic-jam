import type { webBoardStore } from "./web-board-store.ts";

type Store = Pick<ReturnType<typeof webBoardStore>, "journal" | "pendingDrafts" | "recoveries" | "deleteRecovery">;
type Release = () => void;

/** Fired in this window when a recovery draft is discarded. Other windows get a storage event. */
export const JOURNALS_CHANGED = "vic-jam:journals-changed";
// A reload can start before the browser has let go of the old page's lock.
const RELOAD_WAIT = 400;
const inUse = "This recovery draft is open in another tab. Close it there first.";

// Locks this window is letting go of. A drawing opened right after another waits for them.
const closing = new Set<Promise<void>>();

/**
 * Every open cloud drawing holds a lock on its own recovery journal, scoped by account. The browser releases it when
 * the tab closes or crashes, so a journal without a lock is left over and a journal with one is being edited.
 */
export function journalClaims(account = "", identify: () => Promise<string | undefined>, locks: LockManager | null | undefined = globalThis.navigator?.locks) {
  const prefix = `vic-jam:journal:${account}:`;
  let known: string | undefined;

  /** Drafts, without those that someone else signed in here made. Unknown on either side is not someone else. */
  async function drafts(store: Store) {
    const rows = store.recoveries();
    if (!rows.some(row => row.account)) return { rows };
    const me = known ??= await identify();
    return { me, rows: rows.filter(row => !me || !row.account || row.account === me) };
  }

  async function claim(key: string, wait = 0): Promise<Release | undefined> {
    if (!locks) return undefined;
    await Promise.all(closing);
    return new Promise(resolve => {
      const held: Promise<void> = locks.request(prefix + key, wait ? { signal: AbortSignal.timeout(wait) } : { ifAvailable: true }, lock => {
        if (!lock) return resolve(undefined);
        return new Promise<void>(done => resolve(() => {
          closing.add(held);
          done();
        }));
      }).catch(() => resolve(undefined)).then(() => { closing.delete(held); });
    });
  }

  /**
   * Chooses the journal for a visit: this tab's own, or else one that an earlier visit left behind, or else a new one.
   * A duplicated tab arrives with the key of a tab that is still open, so it gets a new one. Edits load without being
   * asked for only when they are known to be this account's, because they are then sent as this account.
   */
  async function open(store: Store, id: string, own?: string): Promise<{ key: string; release: Release }> {
    const { me, rows } = await drafts(store);
    const foreign = !!own && !rows.some(row => row.key === own) && store.recoveries().some(row => row.key === own);
    if (own && !foreign) {
      const release = locks ? await claim(own, RELOAD_WAIT) : () => {};
      if (release) return { key: own, release };
    } else if (me) {
      for (const key of store.pendingDrafts(id, me)) {
        const release = await claim(key);
        // The tab that had it may have finished saving in the meantime.
        if (release && store.pendingDrafts(id, me).includes(key)) return { key, release };
        release?.();
      }
    }
    const key = crypto.randomUUID();
    return { key, release: await claim(key) ?? (() => {}) };
  }

  /** Whether a journal is open in some tab. Unsure counts as yes: it is then never taken over or discarded. */
  async function openKeys(): Promise<(key: string) => boolean> {
    try {
      const { held = [] } = await locks!.query();
      const names = new Set(held.map(lock => lock.name));
      return key => names.has(prefix + key);
    } catch {
      return () => true;
    }
  }

  /** Edits to this drawing that are on this device but not in this tab. `key` names a draft that no tab has open. */
  async function elsewhere(store: Store, id: string, own: string): Promise<Elsewhere | undefined> {
    const others = (await drafts(store)).rows.filter(row => row.board.id === id && row.key !== own);
    if (!others.length) return undefined;
    const isOpen = await openKeys();
    return { key: others.find(row => !isOpen(row.key))?.key };
  }

  /** Only after the user confirmed it. `revision` is what they were shown, so later edits are never discarded unseen. */
  async function discard(store: Store, key: string, revision?: number) {
    const release = await claim(key);
    if (!release) throw new Error(inUse);
    try {
      const maker = store.recoveries().find(row => row.key === key)?.account;
      if (maker && maker !== await identify()) {
        throw new Error("Couldn’t confirm that these edits are yours. Sign in with the account that made them, then try again.");
      }
      store.deleteRecovery(key, revision);
    } finally {
      release();
    }
    globalThis.dispatchEvent?.(new Event(JOURNALS_CHANGED));
  }

  return { claim, drafts, open, openKeys, elsewhere, discard };
}

export type Elsewhere = { key?: string };
