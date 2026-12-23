import { BoardServiceError, type boardService } from "./cloud.ts";
import type { CommentRequest } from "./comments.ts";
import { imageIds, type Board } from "./model.ts";
import type { Beat } from "./presence.ts";
import { JournalTaken, type Journal } from "./web-board-store.ts";

type EditService = ReturnType<typeof boardService>["edit"];
// Sync can never delete a drawing, so it is not given the means to. Without presence or comments it still saves as usual.
type Service = Omit<EditService, "delete" | "presence" | "comments"> & Partial<Pick<EditService, "presence" | "comments">>;
type Status = "Pending" | "Saving…" | "Saved to cloud" | "Offline" | "Sync error" | "Conflict" | "Deleted";
type Snapshot = {
  board: Board; status: Status; message?: string; unsafe?: boolean;
  /** How many times another session's save has replaced the board here. Undo never crosses one. */
  remote: number;
  /** A newer save is ready and waits for the edit in progress here to finish. */
  waiting?: boolean;
};
const SAVE_DELAY = 650;
const deletedMessage = (unsynced: boolean) => "Its creator deleted it for everyone, so it can’t be saved or reopened. "
  + (unsynced ? "Your edits that hadn’t saved are in a recovery copy on this device. " : "")
  + "Save a JSON copy to keep what’s on screen.";

export function cloudSync(options: {
  board: Board;
  journal?: Journal;
  persist: (entry?: Journal) => void;
  service: Service;
  loadImage: (id: string) => Promise<Blob>;
  online: () => boolean;
  /** The Worker said this board was deleted. Called once, so the profile can forget it. */
  onDeleted?: (id: string) => void;
}) {
  const { service, persist, loadImage, online } = options;
  let pending = options.journal;
  const id = options.board.id;
  let state: Snapshot = { board: options.board, status: pending ? "Pending" : "Saved to cloud", remote: 0 };
  let baseRevision = pending ? pending.baseRevision : options.board.revision;
  let savedBoard = pending ? undefined : options.board;
  const uploaded = pending ? new Set<string>() : imageIds(options.board);
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false, saving = false, generation = 0, retries = 0;
  // Terminal. A deleted board is never created, saved or retried again, however the request arrives.
  let deleted = false;
  // Another session's newer save, read but not on screen yet.
  let incoming: Board | undefined;
  // The board with text from an open edit. Only the journal gets it, so a reload or a crash keeps the text.
  let held: Board | undefined;
  let reading = false;
  let busy = () => false;
  let commented = (_version: number) => {};

  function show(status: Status, message?: string, unsafe?: boolean) {
    state = { ...state, status, message, unsafe };
    for (const listener of listeners) listener();
  }

  function store() {
    try {
      persist(held ? { ...pending, baseRevision, board: held } : pending);
      return true;
    } catch (error) {
      show("Sync error", error instanceof JournalTaken
        ? "Another tab changed this tab’s recovery draft, so new edits here aren’t being stored. Save JSON before leaving."
        : "Couldn’t store recovery data in this profile. Save JSON before leaving.", true);
      return false;
    }
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    if (active && !deleted && !saving && pending && !pending.conflict) timer = setTimeout(() => void sync(), delay);
  }

  // Unsynced edits stay in the journal (a labelled recovery draft); nothing more is sent.
  function gone() {
    if (!deleted) {
      deleted = true;
      options.onDeleted?.(id);
    }
    clearTimeout(timer);
    // A save already on its way can't bring the board back, and its answer no longer matters.
    generation++;
    saving = false;
    showDeleted(store());
  }
  const showDeleted = (stored = true) => show("Deleted", deletedMessage(!!(pending || held)), !stored);

  function conflict() {
    pending!.conflict = true;
    if (store()) show("Conflict", "Another session saved a newer version first. Your edits here weren’t sent over it. They are in a recovery draft.");
  }

  // Unsaved work, a save on its way or a deletion always comes before someone else's version.
  const clean = () => active && !deleted && !saving && !pending;

  /** Shows a newer save from another session once nothing here is unsaved or in the middle of an edit. */
  function settle() {
    if (!incoming || !clean()) return;
    if (busy()) {
      if (state.waiting) return;
      state = { ...state, waiting: true };
      return show(state.status, state.message, state.unsafe);
    }
    const board = incoming;
    incoming = undefined;
    baseRevision = board.revision;
    savedBoard = board;
    for (const asset of imageIds(board)) uploaded.add(asset);
    state = { ...state, board, remote: state.remote + 1, waiting: undefined };
    show("Saved to cloud");
  }

  /** The room holds this revision. Read the document only if it is newer and nothing here is unsaved. */
  async function noticed(revision: number) {
    settle();
    if (reading || !clean() || revision <= Math.max(baseRevision!, incoming?.revision ?? 0)) return;
    reading = true;
    const turn = generation;
    try {
      const board = await service.read(id);
      // Anything edited or saved here during the read wins its turn. The usual revision check then decides.
      if (turn !== generation || !clean() || board.revision <= baseRevision!) return;
      incoming = board;
      settle();
    } catch (error) {
      if (turn === generation) lost(error);
    } finally {
      reading = false;
    }
  }

  // Only a deletion matters. Text still being typed first joins the board, and its save then finds the same answer.
  function lost(error: unknown) {
    if (error instanceof BoardServiceError && error.status === 410 && active && !deleted && !busy()) gone();
  }

  async function presence(beat: Beat, signal?: AbortSignal) {
    try {
      const { revision, comments, ...company } = await service.presence!(id, beat, signal);
      if (!beat.leave) {
        void noticed(revision);
        commented(comments);
      }
      return company;
    } catch (error) {
      if (!beat.leave) lost(error);
      throw error;
    }
  }

  function accept(saved: Board, submitted: number) {
    const ahead = saved.revision > submitted;
    if (pending!.board.revision > submitted && ahead) return conflict();
    // A retry can learn that its save landed and that someone has saved since. Theirs then arrives like any other.
    const mine = ahead ? pending!.board : saved;
    if (ahead) incoming = saved;
    baseRevision = mine.revision;
    savedBoard = mine;
    for (const asset of imageIds(mine)) uploaded.add(asset);
    if (pending!.board.revision > submitted) {
      pending = { board: pending!.board, baseRevision };
    } else {
      pending = undefined;
      state = { ...state, board: mine };
    }
    if (store()) show(pending ? "Pending" : "Saved to cloud");
  }

  async function sync() {
    clearTimeout(timer);
    if (deleted) return showDeleted();
    if (!active || saving || pending?.conflict) return;
    if (pending?.baseRevision === null) pending.createTitle ??= pending.board.title;
    if (!store()) return;
    if (!pending) return show("Saved to cloud");
    if (!online()) return show("Offline", "Edits are kept on this device and will sync when you reconnect.");
    const turn = generation;
    saving = true;
    show("Saving…");
    let delay = SAVE_DELAY;
    try {
      if (pending.baseRevision === null) {
        const saved = await service.create(id, pending.createTitle!);
        if (turn !== generation) return;
        accept(saved, 0);
      } else {
        const base = pending.baseRevision;
        const attempt = pending.attempt ??= { board: pending.board, requestId: crypto.randomUUID() };
        // Journal the exact request before sending it, including the base and UUID.
        if (!store()) return;
        for (const asset of imageIds(attempt.board)) {
          if (uploaded.has(asset)) continue;
          const blob = await loadImage(asset).catch(() => undefined);
          if (turn !== generation) return;
          if (blob) await service.uploadImage(id, asset, blob);
          else await service.readImage(id, asset); // Already durable, but absent from this profile’s image cache.
          if (turn !== generation) return;
          uploaded.add(asset);
        }
        const saved = await service.save(attempt.board, base, attempt.requestId);
        if (turn !== generation) return;
        accept(saved, attempt.board.revision);
      }
      retries = 0;
    } catch (error) {
      if (turn !== generation) return;
      if (error instanceof BoardServiceError && error.status === 410) gone();
      else if (!online()) show("Offline", "Edits are kept on this device and will sync when you reconnect.");
      else if (error instanceof BoardServiceError && error.status === 409) conflict();
      else {
        show("Sync error", "Edits are kept on this device. Check your connection or site access and retry.");
        if (error instanceof BoardServiceError && (error.status === 0 || error.status === 429 || error.status >= 500)) {
          delay = Math.min(30_000, 3_000 * 2 ** retries++);
        }
      }
    } finally {
      if (turn === generation) {
        saving = false;
        settle();
        if (state.status === "Pending" || delay > SAVE_DELAY) schedule(delay);
      }
    }
  }

  function stage(board: Board) {
    // An edit made over a waiting version is based on the old one. The save finds that out and keeps both.
    incoming = held = undefined;
    state = { ...state, board, waiting: undefined };
    pending = { ...pending, baseRevision, board, setAside: undefined };
    const stored = store();
    if (deleted) return showDeleted(stored);
    if (!stored) return;
    if (pending.conflict) return conflict();
    if (!online()) show("Offline", "Edits are kept on this device and will sync when you reconnect.");
    else if (!saving && state.status !== "Sync error") show("Pending");
    else show(state.status, state.message);
    schedule(baseRevision === null ? 0 : SAVE_DELAY);
  }

  function start() {
    active = true;
    if (deleted) return;
    if (pending?.conflict) conflict();
    else schedule(0);
  }

  function stop() {
    active = saving = false;
    incoming = undefined;
    if (state.waiting) state = { ...state, waiting: undefined };
    generation++;
    clearTimeout(timer);
  }

  return {
    start, stop, stage, retry: sync,
    /** Journals an unfinished edit without showing or sending it. Undefined goes back to the board as it stands. */
    keep(board?: Board) {
      held = board;
      // New typing in a draft that was set aside makes it current again, as a finished edit does.
      if (board && pending?.setAside) pending = { ...pending, setAside: undefined };
      const stored = store();
      if (deleted) showDeleted(stored);
    },
    /** This profile just deleted the board, so there is no need to wait for the next save to find out. */
    markDeleted: gone,
    discard() { stop(); persist(undefined); },
    /** The user chose the cloud version. The edits stay in their recovery draft, but don't open by themselves again. */
    setAside() {
      if (!pending) return;
      pending = { ...pending, setAside: true };
      store();
    },
    snapshot: () => state,
    settle,
    /** While `check` is true, a newer save waits instead of replacing the board. */
    hold(check: () => boolean) {
      busy = check;
      return () => { if (busy === check) busy = () => false; };
    },
    presence: service.presence && presence,
    /** Comments pass through. They never enter the journal, wait for a save or make one wait. */
    comments: service.comments && ((request: CommentRequest, signal?: AbortSignal) => service.comments!(id, request, signal)),
    /** Calls `listener` with the newest comment version that each beat reports. */
    onComments(listener: (version: number) => void) {
      commented = listener;
      return () => { if (commented === listener) commented = () => {}; };
    },
    /** Presence needs a board that exists in the cloud and a connection. */
    reachable: () => active && !deleted && baseRevision !== null && online(),
    hasNotionRef: (id: string, ref: string) => savedBoard?.nodes.find(node => node.id === id)?.notion?.ref === ref,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type CloudSync = ReturnType<typeof cloudSync>;