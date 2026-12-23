import { useEffect, useState, useRef, useSyncExternalStore } from "react";
import type { CloudSync } from "./cloud-sync";
import { codeLimitMessage, maxCloudBoardBytes, utf8Bytes } from "./code.ts";
import { boardFiles as files, DraftConflict, DraftDeleted } from "./files.ts";
import { holdImages } from "./image-use.ts";
import { tableLimitMessage, withCell } from "./table.ts";
import { applyBatch, createBoard, imageIds, keepDocuments, omitSectionNotes, type Board, type BoardEdge, type BoardNode, type Edit } from "./model.ts";

const noSubscription = () => () => {};
const noSnapshot = () => undefined;
const NOTE_DELAY = 400;
const readOnlyMessage = "This drawing was deleted, so changes can’t be saved. Save a JSON copy or keep it as a local draft.";

function initial() {
  try {
    const board = files.load();
    return board ? { board, error: "" } : { board: createBoard(), error: "", saveOnOpen: true };
  } catch (error) {
    try {
      const backup = files.recover();
      if (backup)
        return {
          board: { ...backup, id: crypto.randomUUID() },
          error: "Recovered previous copy. Save a JSON file now.",
        };
    } catch {
      /* Keep corrupted bytes in storage for recovery. */
    }
    return { board: createBoard(), error: String(error) };
  }
}

export function useDocument(review?: Board, cloud?: CloudSync) {
  // Review and cloud documents must not replace the local editor draft.
  const [start] = useState(() => {
    const board = review ?? cloud?.snapshot().board;
    return board ? { board, error: "" } : initial();
  });
  const [local, setBoard] = useState(start.board);
  const sync = useSyncExternalStore(cloud?.subscribe ?? noSubscription, cloud?.snapshot ?? noSnapshot,
    cloud?.snapshot ?? noSnapshot);
  const board = sync?.board ?? local;
  const current = useRef(board);
  if (sync) current.current = board;
  const past = useRef<Board[]>([]),
    future = useRef<Board[]>([]);
  const [error, setError] = useState(start.error);
  const [status, setStatus] = useState("Local draft");
  const [conflict, setConflict] = useState(false);
  // This local draft was deleted, here or in another tab. What's on screen stays, read-only, until the user leaves.
  // "unsaved" means edits exist only in this tab.
  const [draftGone, setDraftGone] = useState<{ unsaved: boolean }>();
  const isDeleted = () => cloud ? cloud.snapshot().status === "Deleted" : !!draftGone;
  const flushing = useRef(false);
  // Typing reaches the board in short bursts, so each keystroke doesn't validate and store it.
  const typing = useRef<{ id: string; notes: string; timer: number }>(undefined);
  const [writing, setWriting] = useState(false);
  // The cell being typed in. Every flush, including undo, save and leaving, commits it as one undo step.
  const cell = useRef<{ id: string; row: number; column: number; text: string }>(undefined);

  // What finishing the open label or text box would change. It stays out of the board and its history until
  // then, but every store gets it, so a reload or a crash keeps the text.
  const label = useRef<{ edits: Edit[]; stored: boolean }>(undefined);

  useEffect(() => {
    if (review || cloud || draftGone) return;
    if (!start.saveOnOpen && board === start.board && !board.revision && !board.nodes.length) return;
    let active = true;
    setStatus("Saving…");
    files
      .save(withLabel() ?? board)
      .then(() => {
        if (!active) return;
        setStatus("Saved locally");
        setConflict(false);
      })
      .catch((reason) => {
        if (active && reason instanceof DraftDeleted) {
          setConflict(false);
          setDraftGone(gone => gone ?? { unsaved: true });
        } else if (active) {
          setStatus("Unsaved");
          setConflict(reason instanceof DraftConflict);
          setError(String(reason));
        }
      });
    return () => {
      active = false;
    };
  }, [board, start, review, cloud, draftGone]);

  // Other tabs must not clean up images this editor can still show or undo to.
  useEffect(() => review ? undefined : holdImages(), [review]);

  useEffect(() => {
    if (!cloud) return;
    cloud.start();
    window.addEventListener("online", cloud.retry);
    return () => {
      window.removeEventListener("online", cloud.retry);
      cloud.stop();
    };
  }, [cloud]);

  useEffect(() => {
    if (review) return;
    function leave(event: BeforeUnloadEvent) {
      const unfinished = !!label.current && !label.current.stored ||
        (cloud ? cloud.snapshot().unsafe : draftGone ? draftGone.unsaved : !!typing.current || !!cell.current || status === "Unsaved" || status === "Saving…");
      flush();
      if (unfinished) event.preventDefault();
    }
    function hide() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("beforeunload", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("beforeunload", leave);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [review, status, cloud, draftGone]);

  function replace(next: Board) {
    if (review) return;
    // A deleted drawing is read-only. Text typed before the deletion still joins the copy the user can export.
    if (!flushing.current && refuse()) return;
    current.current = next;
    if (cloud) cloud.stage(next);
    else setBoard(next);
    if (label.current) storeLabel();
  }

  /** The board as it would be if the open edit finished now. Undefined without one, or if its text is refused. */
  function withLabel() {
    const board = current.current;
    if (!label.current) return;
    try {
      const next = applyBatch(board, { baseRevision: board.revision, edits: label.current.edits });
      // A local draft can only go back to the text from before the edit while the revision stays the same.
      return cloud ? next : { ...next, revision: board.revision };
    } catch {
      return;
    }
  }

  function storeLabel() {
    const pending = label.current, board = withLabel();
    if (cloud) {
      cloud.keep(board); // A store that fails marks the drawing unsafe, which also warns before leaving.
      if (pending) pending.stored = !!board;
    } else {
      files.save(board ?? current.current).then(() => { if (pending && board) pending.stored = true; }, () => {});
    }
  }

  /** Call with each change to an open label or text box, and with nothing once the edit is over. */
  function holdLabel(edits: Edit[] = []) {
    if (review || (!edits.length && !label.current)) return;
    label.current = edits.length ? { edits, stored: false } : undefined;
    storeLabel();
  }

  function refuse() {
    if (!isDeleted()) return false;
    setError(readOnlyMessage);
    return true;
  }

  // Include text still in the debounce window without asking export to save or change the draft.
  function snapshotForExport() {
    const board = current.current;
    const edit = typing.current;
    if (!edit) return board;
    const node = board.nodes.find(item => item.id === edit.id);
    if (!node || node.notion || (node.notes ?? "") === edit.notes) return board;
    return applyBatch(board, { baseRevision: board.revision, edits: [
      { type: "updateNode", id: edit.id, patch: { notes: edit.notes } },
    ] });
  }

  // Notes stay out of canvas history. The sidebar keeps its own undo for each section.
  function flush() {
    const outer = flushing.current; // Committing a cell flushes again on its way.
    flushing.current = true;
    try {
      flushTyped();
    } finally {
      flushing.current = outer;
    }
  }

  function flushTyped() {
    flushCell();
    if (!typing.current) return;
    clearTimeout(typing.current.timer);
    try {
      const next = snapshotForExport();
      if (next !== current.current) replace(next);
    } catch (reason) {
      setError(String(reason));
    } finally {
      typing.current = undefined;
      setWriting(false);
    }
  }

  function write(id: string, notes: string) {
    if (review || current.current.nodes.find(node => node.id === id)?.notion || refuse()) return;
    if (typing.current && typing.current.id !== id) flush();
    // Keep the first timer. Steady typing still saves every burst.
    typing.current = { id, notes, timer: typing.current?.timer ?? window.setTimeout(flush, NOTE_DELAY) };
    if (cloud) flush(); // Persist notes to the outbox now; only the network write is debounced.
    else setWriting(true);
  }

  // Code goes to the board and its store with the keystroke, so closing or switching right away keeps it.
  // Like notes, it stays out of canvas history: each panel keeps its own undo.
  function writeSource(id: string, source: string) {
    if (review || refuse()) return;
    flush();
    const previous = current.current;
    const node = previous.nodes.find(item => item.id === id && item.type === "code");
    if (!node || node.source === source) return;
    try {
      replace(applyBatch(previous, { baseRevision: previous.revision, edits: [
        { type: "updateNode", id, patch: { source } },
      ] }));
    } catch (reason) {
      setError(String(reason));
      return;
    }
    // The cloud journal is written by replace. A local draft doesn't wait for the next render.
    // The save that follows the render reports any failure.
    if (!cloud) files.save(current.current).catch(() => {});
  }

  // Typing in a table cell is held here until the cell is done or anything else asks to flush.
  // It is committed against the board as it is now, so another person's change to a different cell stays.
  function writeCell(id: string, row: number, column: number, text: string) {
    if (review || refuse()) return;
    if (cell.current && cell.current.id !== id) flushCell();
    cell.current = { id, row, column, text };
  }

  function discardCell() {
    cell.current = undefined;
  }

  function flushCell() {
    const pending = cell.current;
    if (!pending) return;
    cell.current = undefined;
    const board = current.current;
    const node = board.nodes.find(item => item.id === pending.id && item.type === "table");
    const cells = node?.cells && withCell(node.cells, pending, pending.text);
    if (!node?.cells || (cells && node.cells[pending.row][pending.column] === pending.text)) return;
    if (!cells) {
      setError("A cell you were typing in was removed. Its text: " + pending.text.slice(0, 200));
      return;
    }
    // Like code, a local draft doesn't wait for the next render, so closing right away keeps the text.
    if (apply([{ type: "updateNode", id: pending.id, patch: { cells } }]) && !cloud) files.save(current.current).catch(() => {});
  }

  // Keep both sides of a conflict. The other tab's version stays under its original draft.
  function fork() {
    flush();
    const { current: mine } = current;
    replace({ ...mine, id: crypto.randomUUID(), title: `${mine.title} (my copy)` });
    setError("");
  }

  // Only the uninterrupted first label belongs to the connected shape's undo step.
  const extension = useRef<{
    edge: BoardEdge;
    board: Board;
    past: Board[];
    future: Board[];
  } | undefined>(undefined);

  // Undo restores whole snapshots, so a step from before another session's save would take their work back too.
  const remote = useRef(sync?.remote);
  if (remote.current !== sync?.remote) {
    remote.current = sync?.remote;
    past.current = [];
    future.current = [];
    extension.current = undefined;
  }

  function switchNotes(boardId: string, id: string, link?: { ref: string; source: string }) {
    if (review || refuse()) return false;
    flush();
    const previous = current.current;
    const section = previous.nodes.find(node => node.id === id && node.type === "section");
    if (previous.id !== boardId || !section || (link && (section.notion || (section.notes ?? "") !== link.source))) return false;
    const notion = link && { ref: link.ref };
    const next = applyBatch(previous, { baseRevision: previous.revision, edits: [
      { type: "updateNode", id, patch: { notion, notes: undefined } },
    ] });
    if (link) {
      const linked = new Set([id]);
      past.current = past.current.map(board => omitSectionNotes(board, linked));
      future.current = future.current.map(board => omitSectionNotes(board, linked));
    }
    extension.current = undefined;
    replace(next);
    return true;
  }

  // The asynchronous reference belongs to the original paste, not a second undo step.
  function attachNotionCard(boardId: string, id: string, ref: string) {
    if (review || current.current.id !== boardId) return;
    const attach = (board: Board) => {
      const node = board.nodes.find(item => item.id === id);
      if (node?.type !== "link" || !node.notion || node.notion.ref) return board;
      return applyBatch(board, { baseRevision: board.revision, edits: [
        { type: "updateNode", id, patch: { notion: { ...node.notion, ref } } },
      ] });
    };
    past.current = past.current.map(attach);
    future.current = future.current.map(attach);
    const next = attach(current.current);
    if (next !== current.current) replace(next);
  }

  function apply(edits: Edit[], amend = false) {
    if (review || (!flushing.current && refuse())) return;
    flush();
    const previous = current.current;
    try {
      const next = applyBatch(previous, { baseRevision: previous.revision, edits });
      // A pasted or new code panel must still fit the hosted document.
      if (cloud && edits.some(edit => edit.type === "create" && edit.node.source !== undefined) &&
          utf8Bytes(JSON.stringify(next)) > maxCloudBoardBytes) throw new Error(codeLimitMessage);
      if (cloud && edits.some(edit => edit.type === "create" ? edit.node.cells : edit.type === "updateNode" && edit.patch.cells) &&
          utf8Bytes(JSON.stringify(next)) > maxCloudBoardBytes) throw new Error(tableLimitMessage);
      if (!amend) past.current = [...past.current.slice(-99), previous];
      future.current = [];
      extension.current = undefined;
      label.current = undefined; // The edit is finished, and these are its changes.
      replace(next);
      return true;
    } catch (reason) {
      setError(String(reason));
    }
  }

  // A copy made after a conflict keeps its new identity when undo reaches older snapshots.
  function restore(snapshot: Board) {
    const { id, revision } = current.current;
    replace({ ...keepDocuments(snapshot, current.current), id, revision: revision + 1 });
  }

  function commit(...edits: Edit[]) {
    return apply(edits);
  }

  function createConnected(placement: Edit[], edge: BoardEdge) {
    flush();
    const before = { edge, board: current.current, past: past.current, future: future.current };
    if (apply([...placement, { type: "connect", edge }])) extension.current = before;
  }

  function finishNodeLabel(id: string, patch: Partial<Omit<BoardNode, "id">> | undefined, cancel: boolean) {
    return finishFirstLabel(id, patch ? [{ type: "updateNode", id, patch }] : [], cancel);
  }

  /** The first label of a shape that a connector just created joins that creation. Canceling it takes both back. */
  function finishFirstLabel(id: string, edits: Edit[], cancel: boolean) {
    const pending = extension.current;
    extension.current = undefined;
    const initial = pending?.edge.to === id;
    if (initial && cancel) {
      flush();
      past.current = pending.past;
      future.current = pending.future;
      restore(pending.board);
      if (typeof pending.edge.from === "string") return pending.edge.from;
    }
    if (edits.length) apply(edits, initial);
  }

  function history(redo = false) {
    if (refuse()) return;
    flush();
    extension.current = undefined;
    const next = (redo ? future : past).current.pop();
    if (!next) return;
    (redo ? past : future).current.push(current.current);
    restore(next);
  }

  async function save() {
    if (review) return;
    flush();
    try {
      await files.download(current.current);
    } catch (reason) {
      setError(String(reason));
    }
  }

  function switchTo(next: Board) {
    extension.current = undefined;
    label.current = undefined;
    past.current = [];
    future.current = [];
    setError("");
    // Leaving a deleted draft: the next one is a normal, editable board.
    setDraftGone(undefined);
    current.current = next;
    if (cloud) cloud.stage(next);
    else setBoard(next);
    return next;
  }

  // The user deleted the open drawing from Documents. It stays on screen, read-only, with a way to keep a copy.
  function markDeleted() {
    flush();
    if (cloud) cloud.markDeleted();
    else setDraftGone({ unsaved: false });
  }

  /** Images the open drawing or its undo history can still show. */
  function imagesInUse() {
    const assets = new Set<string>();
    for (const item of [current.current, ...past.current, ...future.current]) for (const asset of imageIds(item)) assets.add(asset);
    return assets;
  }

  const mayLeaveDeleted = () => !draftGone?.unsaved ||
    window.confirm("This drawing was deleted in another tab, and your last edits exist only here. Leave without saving a JSON copy?");

  async function openDraft(id: string) {
    if (review) return;
    if (current.current.id === id) {
      files.setRecentRemoved(id, false);
      return;
    }
    flush();
    const previous = current.current;
    if (!draftGone && (previous !== start.board || previous.revision || previous.nodes.length)) {
      try {
        await files.save(previous);
      } catch {
        setStatus("Unsaved");
        throw new Error("Couldn’t save the current board. Keep it open and save a JSON copy before reloading.");
      }
    }
    try {
      return switchTo(await files.activate(id));
    } catch {
      throw new Error("Couldn’t open this draft. The current board is still open.");
    }
  }

  async function keepLocal() {
    const mine = snapshotForExport();
    const copy = { ...mine, id: crypto.randomUUID(), title: `${mine.title} (recovered)` };
    await files.save(copy);
    if (cloud) cloud.discard();
    else switchTo(copy);
  }

  async function open(blank = false) {
    if (review) return;
    flush();
    if (cloud) {
      try {
        const next = await files.pick();
        if (next) await files.save(next.id === board.id ? { ...next, id: crypto.randomUUID() } : next);
        return next;
      } catch (reason) {
        setError(String(reason));
        return;
      }
    }
    if (draftGone ? !mayLeaveDeleted() :
      (current.current.nodes.length || status === "Unsaved") &&
      !window.confirm(status === "Unsaved"
        ? "This board could not be saved. Switch anyway and lose unsaved edits?"
        : "Switch boards? Return through Drafts in this profile or save a JSON backup first.")
    )
      return;
    try {
      const next = blank ? createBoard() : await files.pick();
      if (!next) return;
      return switchTo(next);
    } catch (reason) {
      setError(String(reason));
    }
  }

  return {
    board,
    commit,
    createConnected,
    finishNodeLabel,
    finishFirstLabel,
    history,
    save,
    open,
    get current() { return current.current; },
    drafts: files.drafts,
    openDraft,
    write,
    writeSource,
    writeCell,
    discardCell,
    holdLabel,
    switchNotes,
    attachNotionCard,
    flush,
    /** Text typed here that hasn't reached the board. */
    holdsText: () => !!typing.current || !!cell.current,
    snapshotForExport,
    fork,
    keepLocal,
    sync,
    conflict,
    /** Set once the open drawing is known to be deleted. Edits are refused from then on. */
    deleted: cloud ? sync?.status === "Deleted" : !!draftGone,
    markDeleted,
    imagesInUse,
    mayLeaveDeleted,
    status: sync?.status ?? (draftGone ? "Deleted" : undefined) ?? (writing && status !== "Unsaved" ? "Saving…" : status),
    error,
    setError,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  };
}
