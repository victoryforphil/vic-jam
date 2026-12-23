import { useEffect, useState, useRef, useSyncExternalStore } from "react";
import type { CloudSync } from "./cloud-sync";
import { codeLimitMessage, maxCloudBoardBytes, utf8Bytes } from "./code.ts";
import { boardFiles as files, DraftConflict } from "./files.ts";
import { tableLimitMessage, withCell } from "./table.ts";
import { applyBatch, createBoard, keepDocuments, omitSectionNotes, type Board, type BoardEdge, type BoardNode, type Edit } from "./model.ts";

const noSubscription = () => () => {};
const noSnapshot = () => undefined;
const NOTE_DELAY = 400;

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
  // Typing reaches the board in short bursts, so each keystroke doesn't validate and store it.
  const typing = useRef<{ id: string; notes: string; timer: number }>(undefined);
  const [writing, setWriting] = useState(false);
  // The cell being typed in. Every flush, including undo, save and leaving, commits it as one undo step.
  const cell = useRef<{ id: string; row: number; column: number; text: string }>(undefined);

  useEffect(() => {
    if (review || cloud) return;
    if (!start.saveOnOpen && board === start.board && !board.revision && !board.nodes.length) return;
    let active = true;
    setStatus("Saving…");
    files
      .save(board)
      .then(() => {
        if (!active) return;
        setStatus("Saved locally");
        setConflict(false);
      })
      .catch((reason) => {
        if (active) {
          setStatus("Unsaved");
          setConflict(reason instanceof DraftConflict);
          setError(String(reason));
        }
      });
    return () => {
      active = false;
    };
  }, [board, start, review, cloud]);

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
      const unfinished = cloud ? cloud.snapshot().unsafe : !!typing.current || !!cell.current || status === "Unsaved" || status === "Saving…";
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
  }, [review, status, cloud]);

  function replace(next: Board) {
    if (review) return;
    // A deleted cloud drawing is read-only. Nothing more is saved, and the user keeps what they have to export.
    if (cloud?.snapshot().status === "Deleted") {
      setError("This drawing was deleted, so changes can’t be saved. Save a JSON copy or keep it as a local draft.");
      return;
    }
    current.current = next;
    if (cloud) cloud.stage(next);
    else setBoard(next);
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
    if (review || current.current.nodes.find(node => node.id === id)?.notion) return;
    if (typing.current && typing.current.id !== id) flush();
    // Keep the first timer. Steady typing still saves every burst.
    typing.current = { id, notes, timer: typing.current?.timer ?? window.setTimeout(flush, NOTE_DELAY) };
    if (cloud) flush(); // Persist notes to the outbox now; only the network write is debounced.
    else setWriting(true);
  }

  // Code goes to the board and its store with the keystroke, so closing or switching right away keeps it.
  // Like notes, it stays out of canvas history: each panel keeps its own undo.
  function writeSource(id: string, source: string) {
    if (review) return;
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
    if (review) return;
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

  function switchNotes(boardId: string, id: string, link?: { ref: string; source: string }) {
    if (review) return false;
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
    if (review) return;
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
    if (patch) apply([{ type: "updateNode", id, patch }], initial);
  }

  function history(redo = false) {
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
    past.current = [];
    future.current = [];
    setError("");
    replace(next);
    return next;
  }

  async function openDraft(id: string) {
    if (review) return;
    if (current.current.id === id) {
      files.setRecentRemoved(id, false);
      return;
    }
    flush();
    const previous = current.current;
    if (previous !== start.board || previous.revision || previous.nodes.length) {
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
    cloud?.discard();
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
    if (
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
    switchNotes,
    attachNotionCard,
    flush,
    snapshotForExport,
    fork,
    keepLocal,
    sync,
    conflict,
    status: sync?.status ?? (writing && status !== "Unsaved" ? "Saving…" : status),
    error,
    setError,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  };
}
