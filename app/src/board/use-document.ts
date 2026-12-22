import { useEffect, useState, useRef, useSyncExternalStore } from "react";
import type { CloudSync } from "./cloud-sync";
import { codeLimitMessage, maxCloudBoardBytes, utf8Bytes } from "./code";
import { boardFiles as files, DraftConflict } from "./files";
import { applyBatch, createBoard, keepDocuments, omitSectionNotes, type Board, type BoardEdge, type BoardNode, type Edit } from "./model";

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
  const sync = useSyncExternalStore(cloud?.subscribe ?? noSubscription, cloud?.snapshot ?? noSnapshot);
  const board = sync?.board ?? local;
  const current = useRef(board);
  if (sync) current.current = board;
  const past = useRef<Board[]>([]),
    future = useRef<Board[]>([]);
  const [error, setError] = useState(start.error);
  const [status, setStatus] = useState("Local draft");
  const [conflict, setConflict] = useState(false);
  // Typing reaches the board in short bursts, so each keystroke doesn't validate and store it.
  const typing = useRef<{ id: string; field: "notes" | "source"; text: string; timer: number }>(undefined);
  const [writing, setWriting] = useState(false);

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
      const unfinished = cloud ? cloud.snapshot().unsafe : !!typing.current || status === "Unsaved" || status === "Saving…";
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
    if (!node || (edit.field === "notes" && node.notion) || (node[edit.field] ?? "") === edit.text) return board;
    return applyBatch(board, { baseRevision: board.revision, edits: [
      { type: "updateNode", id: edit.id, patch: { [edit.field]: edit.text } },
    ] });
  }

  // Typing stays out of canvas history. Notes and code panels keep their own undo.
  function flush() {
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

  function keystrokes(id: string, field: "notes" | "source", text: string) {
    if (typing.current && typing.current.id !== id) flush();
    // Keep the first timer. Steady typing still saves every burst.
    typing.current = { id, field, text, timer: typing.current?.timer ?? window.setTimeout(flush, NOTE_DELAY) };
    if (cloud) flush(); // Persist typing to the outbox now; only the network write is debounced.
    else setWriting(true);
  }

  function write(id: string, notes: string) {
    if (review || current.current.nodes.find(node => node.id === id)?.notion) return;
    keystrokes(id, "notes", notes);
  }

  function writeSource(id: string, source: string) {
    if (review || !current.current.nodes.some(node => node.id === id && node.type === "code")) return;
    keystrokes(id, "source", source);
  }

  /** The newest text of a code panel, including keystrokes not yet on the board. */
  function sourceOf(node: BoardNode) {
    const edit = typing.current;
    return edit?.id === node.id && edit.field === "source" ? edit.text : node.source ?? "";
  }

  // Leaving the board through browser history unmounts the editor without a blur.
  const leaving = useRef(() => {});
  leaving.current = () => {
    if (!typing.current) return;
    flush();
    if (!cloud && !review) files.save(current.current).catch(() => {});
  };
  useEffect(() => () => leaving.current(), []);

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
    sourceOf,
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
