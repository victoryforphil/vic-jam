import { LibraryError, libraryService, type LibraryService } from "./library-client.ts";

const KEY = "vic-jam:library-pending";
const CAP = 20;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Pending = { id: string; title: string; reason: "signin" | "other" };
export type RegistrationState = { pending: Pending[]; retrying: boolean };

// A board you created or explicitly opened should join My documents. If the Worker can't be reached, the board
// stays in this tab's pending list (not the account's library) until a deliberate Retry succeeds. The Worker
// still authorizes every add; nothing here grants access or is sent without a user action.
export function libraryRegistration(deps: { service: Pick<LibraryService, "open">; storage: Store }) {
  const listeners = new Set<() => void>();
  let state: RegistrationState = { pending: read(), retrying: false };

  function read(): Pending[] {
    try {
      const value = JSON.parse(deps.storage.getItem(KEY) ?? "[]");
      return Array.isArray(value) ? value.filter((row): row is Pending =>
        typeof row?.id === "string" && typeof row.title === "string" && (row.reason === "signin" || row.reason === "other")).slice(0, CAP) : [];
    } catch {
      return [];
    }
  }
  function set(pending: Pending[], retrying = state.retrying) {
    state = { pending, retrying };
    try { pending.length ? deps.storage.setItem(KEY, JSON.stringify(pending)) : deps.storage.removeItem(KEY); } catch { /* Kept in memory for this page. */ }
    for (const listener of listeners) listener();
  }
  const without = (id: string) => state.pending.filter(row => row.id !== id);

  async function attempt(id: string, title: string) {
    try {
      await deps.service.open(id);
      set(without(id));
      return true;
    } catch (error) {
      if (error instanceof LibraryError && error.kind === "deleted") {
        set(without(id)); // Retrying can't help, so there is nothing to keep reminding about.
        return false;
      }
      const reason = error instanceof LibraryError && error.kind === "signin" ? "signin" as const : "other" as const;
      set([{ id, title, reason }, ...without(id)].slice(0, CAP));
      return false;
    }
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Called only after a created or explicitly opened board. Never throws; a failure is kept visible. */
    register: (id: string, title: string) => attempt(id, title),
    async retry() {
      if (state.retrying) return;
      set(state.pending, true);
      for (const row of [...state.pending]) await attempt(row.id, row.title);
      set(state.pending, false);
    },
    dismiss: (id: string) => set(without(id)),
  };
}

export type LibraryRegistration = ReturnType<typeof libraryRegistration>;

let shared: LibraryRegistration | undefined;
export function sharedRegistration() {
  shared ??= libraryRegistration({
    service: libraryService(),
    storage: (() => { try { return sessionStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } })(),
  });
  return shared;
}
