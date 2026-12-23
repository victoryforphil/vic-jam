import { BoardServiceError, type boardService } from "./cloud.ts";
import { imageIds, type Board } from "./model.ts";
import type { Journal } from "./web-board-store.ts";

// Sync can never delete a drawing, so it is not given the means to.
type Service = Omit<ReturnType<typeof boardService>["edit"], "delete">;
type Status = "Pending" | "Saving…" | "Saved to cloud" | "Offline" | "Sync error" | "Conflict" | "Deleted";
type Snapshot = { board: Board; status: Status; message?: string; unsafe?: boolean };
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
  let state: Snapshot = { board: options.board, status: pending ? "Pending" : "Saved to cloud" };
  let baseRevision = pending ? pending.baseRevision : options.board.revision;
  let savedBoard = pending ? undefined : options.board;
  const uploaded = pending ? new Set<string>() : imageIds(options.board);
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false, saving = false, generation = 0, retries = 0;
  // Terminal. A deleted board is never created, saved or retried again, however the request arrives.
  let deleted = false;

  function show(status: Status, message?: string, unsafe?: boolean) {
    state = { ...state, status, message, unsafe };
    for (const listener of listeners) listener();
  }

  function store() {
    try {
      persist(pending);
      return true;
    } catch {
      show("Sync error", "Couldn’t store recovery data in this profile. Save JSON before leaving.", true);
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
  const showDeleted = (stored = true) => show("Deleted", deletedMessage(!!pending), !stored);

  function conflict() {
    pending!.conflict = true;
    if (store()) show("Conflict", "Someone saved a newer version. Your edits are in a recovery draft.");
  }

  function accept(saved: Board, submitted: number) {
    if (pending!.board.revision > submitted && saved.revision > submitted) return conflict();
    baseRevision = saved.revision;
    savedBoard = saved;
    for (const asset of imageIds(saved)) uploaded.add(asset);
    if (pending!.board.revision > submitted) {
      pending = { board: pending!.board, baseRevision };
    } else {
      pending = undefined;
      state = { ...state, board: saved };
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
        if (state.status === "Pending" || delay > SAVE_DELAY) schedule(delay);
      }
    }
  }

  function stage(board: Board) {
    state = { ...state, board };
    pending = { ...pending, baseRevision, board };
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
    generation++;
    clearTimeout(timer);
  }

  return {
    start, stop, stage, retry: sync,
    /** This profile just deleted the board, so there is no need to wait for the next save to find out. */
    markDeleted: gone,
    discard() { stop(); persist(undefined); },
    snapshot: () => state,
    hasNotionRef: (id: string, ref: string) => savedBoard?.nodes.find(node => node.id === id)?.notion?.ref === ref,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type CloudSync = ReturnType<typeof cloudSync>;