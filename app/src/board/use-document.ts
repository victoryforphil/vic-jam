import { useEffect, useState, useRef } from "react";
import { createBoardFiles } from "./files";
import { applyBatch, createBoard, validateBoard, type Board, type BoardEdge, type BoardNode, type Edit } from "./model";

const files = createBoardFiles(validateBoard);
function initial() {
  try {
    return { board: files.load() ?? createBoard(), error: "" };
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

export function useDocument(review?: Board) {
  // A reviewer must never load, replace or autosave the local editor draft.
  const [start] = useState(() => review ? { board: review, error: "" } : initial());
  const [board, setBoard] = useState(start.board);
  const current = useRef(board);
  const past = useRef<Board[]>([]),
    future = useRef<Board[]>([]);
  const [error, setError] = useState(start.error);
  const [status, setStatus] = useState("Local draft");

  useEffect(() => {
    if (review) return;
    if (board === start.board && !board.revision && !board.nodes.length) return;
    let active = true;
    setStatus("Saving…");
    files
      .save(board)
      .then(() => {
        if (active) setStatus("Saved locally");
      })
      .catch((reason) => {
        if (active) {
          setStatus("Unsaved");
          setError(String(reason));
        }
      });
    return () => {
      active = false;
    };
  }, [board, start, review]);

  function replace(next: Board) {
    if (review) return;
    current.current = next;
    setBoard(next);
  }

  // Only the uninterrupted first label belongs to the connected shape's undo step.
  const extension = useRef<{
    edge: BoardEdge;
    board: Board;
    past: Board[];
    future: Board[];
  } | undefined>(undefined);

  function apply(edits: Edit[], amend = false) {
    const previous = current.current;
    try {
      const next = applyBatch(previous, { baseRevision: previous.revision, edits });
      if (!amend) past.current = [...past.current.slice(-99), previous];
      future.current = [];
      extension.current = undefined;
      replace(next);
      return true;
    } catch (reason) {
      setError(String(reason));
    }
  }

  function commit(...edits: Edit[]) {
    apply(edits);
  }

  function createConnected(placement: Edit[], edge: BoardEdge) {
    const before = { edge, board: current.current, past: past.current, future: future.current };
    if (apply([...placement, { type: "connect", edge }])) extension.current = before;
  }

  function finishNodeLabel(id: string, patch: Partial<Omit<BoardNode, "id">> | undefined, cancel: boolean) {
    const pending = extension.current;
    extension.current = undefined;
    const initial = pending?.edge.to === id;
    if (initial && cancel) {
      past.current = pending.past;
      future.current = pending.future;
      replace({ ...pending.board, revision: current.current.revision + 1 });
      return pending.edge.from;
    }
    if (patch) apply([{ type: "updateNode", id, patch }], initial);
  }

  function history(redo = false) {
    extension.current = undefined;
    const next = (redo ? future : past).current.pop();
    if (!next) return;
    (redo ? past : future).current.push(current.current);
    replace({ ...next, revision: current.current.revision + 1 });
  }

  async function save() {
    if (review) return;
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
    const previous = current.current;
    if (previous.id === id) return;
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

  async function open(blank = false) {
    if (review) return;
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
    status,
    error,
    setError,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  };
}
