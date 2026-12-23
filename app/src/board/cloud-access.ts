import { isTauri } from "@tauri-apps/api/core";
import { accountStorage, forgetAccount, storedAccounts } from "./account-storage.ts";
import { boardService } from "./cloud.ts";
import { mainOrigin } from "./desktop-request.ts";
import { desktopSession, onForget, type DesktopSession } from "./desktop-session.ts";
import { libraryService } from "./library-client.ts";
import { pageSession, sessionProof, type SessionProof } from "./library-cache.ts";
import { webBoardStore } from "./web-board-store.ts";

type Storage = ReturnType<typeof accountStorage>;
export type CloudAccess = {
  /** The site that cloud drawings and their links belong to. Never the desktop app's own address. */
  origin: string;
  account?: string;
  boards: ReturnType<typeof boardService>;
  library: ReturnType<typeof libraryService>;
  storage: Storage;
  store: ReturnType<typeof webBoardStore>;
  proof: SessionProof;
  online: () => boolean;
};

const proofs = new Map<string, SessionProof>();
onForget(account => {
  forgetAccount(account);
  proofs.get(account)?.revoke();
  proofs.delete(account);
});

/** Signed-in cloud access for the desktop, fixed to the account connected now. It stops working for anyone else. */
export function desktopAccess(session: DesktopSession, disk?: Storage): CloudAccess {
  const { account, origin = mainOrigin } = session.state();
  // Nothing is stored under this name on disk, because no drawing opens without an account.
  const name = account ?? "none";
  const storage = accountStorage(name, disk);
  const relay = (message: string, signal?: AbortSignal) => {
    if (!account) return Promise.reject(new Error("Not connected."));
    return session.relay(message, signal, account);
  };
  const signedOut = () => new Response(null, { status: 401 });
  const fetcher = async (url: string, init: RequestInit) => {
    if (!account || !session.connected(account)) return signedOut();
    try {
      return await relay(JSON.stringify({ method: init.method, path: url.slice(origin.length), body: init.body }), init.signal ?? undefined);
    } catch (error) {
      if (!session.connected(account)) return signedOut();
      throw error;
    }
  };
  return {
    origin, account, storage,
    boards: boardService(origin, relay),
    library: libraryService(origin, fetcher as typeof fetch),
    store: webBoardStore(storage),
    proof: proofs.get(name) ?? proofs.set(name, sessionProof()).get(name)!,
    online: () => navigator.onLine && session.connected(account),
  };
}

/** The signed-in cloud as this client reaches it: same-origin in a browser, through the paired browser on the desktop. */
export function cloudAccess(): CloudAccess {
  if (isTauri()) return desktopAccess(desktopSession());
  return {
    origin: location.origin, boards: boardService(location.origin), library: libraryService(),
    storage: localStorage, store: webBoardStore(), proof: pageSession, online: () => navigator.onLine,
  };
}

/** Drawings with edits on this computer that never reached the cloud: this account's, and everyone else's. */
export function unsyncedDrawings(account = desktopSession().state().account, disk?: Storage) {
  const count = (name: string) => webBoardStore(accountStorage(name, disk)).recoveries().length;
  const others = storedAccounts(disk).filter(name => name !== account);
  return { mine: account ? count(account) : 0, others: others.reduce((sum, name) => sum + count(name), 0) };
}

/** Every board an unsynced edit could still send, whoever made it, so image cleanup keeps their pictures. */
export function journaledBoards() {
  return [webBoardStore(), ...(isTauri() ? storedAccounts().map(name => webBoardStore(accountStorage(name))) : [])]
    .flatMap(store => store.journaled());
}
