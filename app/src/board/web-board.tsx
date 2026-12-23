import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Button } from "../components/instrument/button";
import { useAppearance } from "./appearance";
import { BoardServiceError } from "./cloud";
import { cloudAccess } from "./cloud-access";
import { cloudSync, type CloudSync } from "./cloud-sync";
import { desktopSession } from "./desktop-session";
import { Editor } from "./editor";
import { localImage } from "./images";
import { JOURNALS_CHANGED, type Elsewhere } from "./journal-claim";
import { sharedRegistration } from "./library-registration";
import { RegistrationNotice } from "./registration-notice";
import type { BoardChoice } from "./local-drafts";
import { boardFiles } from "./files";
import { createBoard } from "./model";
import { boardPath } from "./web-board-path";
import { webBoardStore } from "./web-board-store";

const TAB_JOURNAL = "vic-jam:web-tab-journal";
type Navigate = (path: string, key?: string, replace?: boolean) => void;

export function resumeWebBoard(navigate: Navigate) {
  try {
    const id = webBoardStore().last();
    if (!id) return false;
    const tab = JSON.parse(sessionStorage.getItem(TAB_JOURNAL) ?? "null");
    navigate(boardPath(id), tab?.id === id ? tab.key : undefined, true);
    return true;
  } catch {
    return false;
  }
}

export function webNavigation(navigate: Navigate, key?: string) {
  function local() {
    try { cloudAccess().store.useLocal(); } catch { /* The legacy local editor still works with portable files. */ }
    navigate("/?local");
  }
  return {
    key,
    local,
    documents: () => navigate("/documents"),
    newBoard() {
      const board = createBoard();
      const draft = crypto.randomUUID();
      cloudAccess().store.journal(draft).write({ board, baseRevision: null, createTitle: board.title });
      navigate(boardPath(board.id), draft);
    },
    /** Desktop only: a new board that stays on this computer. */
    async newDraft() {
      await boardFiles.save(createBoard());
      local();
    },
    async list(): Promise<BoardChoice[]> {
      const drafts = await boardFiles.drafts();
      const { store, claims } = cloudAccess();
      const [isOpen, { rows }] = await Promise.all([claims.openKeys(), claims.drafts(store)]);
      return [
        ...store.recents().map(row => ({ ...row, kind: "cloud" as const })),
        ...rows.map(({ key, board, deleted, created }) => ({ key, id: board.id, title: board.title, revision: board.revision,
          kind: "recovery" as const, deleted, created, open: isOpen(key) })),
        ...drafts.map(row => ({ ...row, kind: "local" as const })),
      ];
    },
    async open(choice: BoardChoice) {
      if (choice.kind === "local") {
        await boardFiles.activate(choice.id);
        local();
        return;
      }
      if (choice.kind === "recovery" && choice.key !== key && (await cloudAccess().claims.openKeys())(choice.key)) {
        throw new Error("This recovery draft is open in another tab. Continue there.");
      }
      navigate(boardPath(choice.id), choice.kind === "recovery" ? choice.key : undefined);
    },
  };
}

export type WebNavigation = ReturnType<typeof webNavigation> & {
  latest?: () => void;
  /** Unsynced edits to the open drawing that this tab doesn't show. */
  elsewhere?: Elsewhere;
};

export function WebBoard({ id, journalKey, explicitOpen, navigate }: {
  id?: string;
  journalKey?: string;
  explicitOpen: boolean;
  navigate: Navigate;
}) {
  const [key, setKey] = useState(journalKey);
  const [elsewhere, setElsewhere] = useState<Elsewhere>();
  const [sync, setSync] = useState<CloudSync>();
  const [error, setError] = useState(id ? "" : "This board address is invalid.");
  const [deleted, setDeleted] = useState(false);
  // Fixed for as long as this drawing is open. If another account signs in, this one can no longer send.
  const [access] = useState(cloudAccess);
  const web: WebNavigation = {
    ...webNavigation(navigate, key), elsewhere,
    latest() {
      if (!id) return;
      sync?.setAside();
      // Its own new journal, so the draft that was set aside isn't taken up again.
      navigate(boardPath(id), crypto.randomUUID());
    },
  };
  useAppearance(); // The loading and error pages show before any editor applies the theme.

  // The desktop connection can drop while a drawing is open. Edits wait on this computer and go out on reconnecting.
  useEffect(() => {
    if (!sync || !isTauri()) return;
    const session = desktopSession();
    let connected = session.connected(access.account);
    const release = session.guard(() => !!sync.snapshot().unsafe);
    const unsubscribe = session.subscribe(() => {
      const before = connected;
      connected = session.connected(access.account);
      if (connected && !before) void sync.retry();
    });
    return () => { release(); unsubscribe(); };
  }, [sync, access]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    let release = () => {};
    async function open(id: string) {
      try {
        const { store, claims } = access;
        const claim = await claims.open(store, id, journalKey);
        if (!active) return claim.release();
        release = claim.release;
        const { key } = claim;
        const outbox = store.journal(key);
        const entry = outbox.read(id);
        // Edits carry the account that made them. Asking doesn't hold up the drawing.
        let account = entry?.account;
        const identified = access.identify().then(value => { account = value ?? account; });
        const { edit } = access.boards;
        // New boards join My documents once the Worker has acknowledged them. Failures never block editing.
        const service = { ...edit, async create(boardId: string, title: string) {
          const created = await edit.create(boardId, title);
          void sharedRegistration().register(boardId, title);
          return created;
        } };
        const board = entry?.board ?? await service.read(id);
        const others = await claims.elsewhere(store, id, key);
        // A draft about to be sent names its sender first.
        if (entry) await identified;
        if (!active) return;
        // Only an explicit open adds or restores. Resume, reload and autosave never do.
        if (explicitOpen) void sharedRegistration().register(id, board.title);
        if (!isTauri()) {
          history.replaceState({ ...history.state, webJournal: key }, "");
          try { sessionStorage.setItem(TAB_JOURNAL, JSON.stringify({ id, key })); } catch { /* Recents still work. */ }
        }
        store.remember(board, explicitOpen ? "explicit" : "resume");
        setKey(key);
        setElsewhere(others);
        setSync(() => cloudSync({ board, journal: entry, service, loadImage: localImage, online: access.online,
          onDeleted: gone => store.markDeleted(gone),
          persist(next) {
            outbox.write(next && { ...next, account });
            if (next) store.remember(next.board);
          },
        }));
      } catch (reason) {
        if (!active) return;
        if (reason instanceof BoardServiceError && reason.status === 410) {
          // A distinct page, not "doesn't exist", and the profile stops offering it.
          try { access.store.markDeleted(id); } catch { /* Recents are optional. */ }
          setDeleted(true);
          return;
        }
        setError(reason instanceof BoardServiceError && [401, 403, 404].includes(reason.status)
          ? "This board doesn’t exist or you don’t have editing access."
          : "Couldn’t open this board. Check your connection and site access, then try again.");
      }
    }
    void open(id);
    return () => { active = false; release(); };
  }, [id, journalKey, explicitOpen, access]);

  // Other tabs and My documents can add, finish or discard drafts of this drawing at any time.
  useEffect(() => {
    if (!sync || !id || !key) return;
    let active = true, turn = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      clearTimeout(timer);
      const mine = ++turn;
      const next = await access.claims.elsewhere(access.store, id!, key!);
      if (!active || mine !== turn) return;
      setElsewhere(old => old?.key === next?.key && !old === !next ? old : next);
      // A tab that closes leaves its draft behind without any event.
      if (next) timer = setTimeout(() => void check(), 3000);
    }
    const stored = (event: StorageEvent) => { if (!event.key || event.key.includes("vic-jam:web-outbox:")) void check(); };
    const changed = () => void check();
    window.addEventListener("storage", stored);
    window.addEventListener(JOURNALS_CHANGED, changed);
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("storage", stored);
      window.removeEventListener(JOURNALS_CHANGED, changed);
    };
  }, [sync, id, key, access]);

  if (sync) return <><Editor compact cloud={sync} web={web} /><RegistrationNotice floating /></>;
  return <main className="jam">
    <section className="surface review-message" role="status">
      <strong>{deleted ? "This drawing was deleted" : error ? "Board unavailable" : "Opening cloud board…"}</strong>
      {deleted && <>
        <p>Its creator deleted it for everyone. The link no longer opens it, and it can’t be restored. JSON copies are not affected.
          If you had edits that never saved, their recovery copy is in My documents, under On this device.</p>
        <Button variant="primary" onClick={web.documents}>My documents</Button>
      </>}
      {error && !deleted && <>
        <p>{error}</p>
        {id && <Button variant="primary" onClick={() => isTauri() ? navigate(boardPath(id), journalKey) : location.reload()}>Try again</Button>}
        <Button variant="ghost" onClick={web.local}>Return to local drafts</Button>
      </>}
    </section>
  </main>;
}