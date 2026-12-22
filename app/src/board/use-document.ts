import { useEffect, useState, useRef } from "react";
import { createBoardFiles } from "./files";
import { applyBatch, createBoard, validateBoard, type Board, type Edit } from "./model";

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

  function commit(...edits: Edit[]) {
    const previous = current.current;
    try {
      const next = applyBatch(previous, { baseRevision: previous.revision, edits });
      past.current = [...past.current.slice(-99), previous];
      future.current = [];
      replace(next);
    } catch (reason) {
      setError(String(reason));
    }
  }

  function history(redo = false) {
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
    history,
    save,
    open,
    isCurrent: (id: string) => current.current.id === id,
    drafts: files.drafts,
    openDraft,
    status,
    error,
    setError,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  };
}
