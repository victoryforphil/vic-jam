import { EyeOff, FolderClock, Trash2, X } from "lucide-react";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/instrument/button";
import { ActionMenu, type MenuAction } from "./action-menu";
import { DeleteDrawing, type Deletion } from "./delete-drawing";
import type { Draft } from "./files";
import { HostedDocumentsAction, type Hosted } from "./hosted-documents";
import { deleteLocalDraft } from "./image-use";
import type { Board } from "./model";
import "./local-drafts.css";

export type RecentBoard = (Draft & { kind: "local" }) |
  { kind: "cloud"; id: string; title: string; removed?: boolean };
export type BoardChoice = RecentBoard | { kind: "recovery"; id: string; key: string; title: string; revision?: number; deleted?: boolean;
    /** False while the drawing exists only in this draft. */
    created?: boolean;
    /** A tab has it open, maybe this one. */
    open?: boolean };
export type DraftControls = { show: (remove?: RecentBoard) => void };

export function boardChoiceKey(choice: BoardChoice) {
  return choice.kind + ":" + (choice.kind === "recovery" ? choice.key : choice.id);
}

type Props = {
  compact: boolean;
  web: boolean;
  current: { id: string; cloud: boolean; key?: string };
  list: () => Promise<BoardChoice[]>;
  open: (choice: BoardChoice) => Promise<void>;
  setRemoved: (choice: RecentBoard, removed: boolean) => void;
  controls?: Ref<DraftControls>;
  /** Desktop only: open the signed-in web library in the system browser. */
  hosted?: Hosted;
  /** The open drawing. Deleting it leaves it on screen, read-only. */
  editor: { board: () => Board; imagesInUse: () => Iterable<string>; markDeleted: () => void };
};

export function LocalDrafts({ compact, web, current, list, open, setRemoved, controls, hosted, editor }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const [drafts, setDrafts] = useState<BoardChoice[]>([]);
  const [change, setChange] = useState<{ choice: RecentBoard; removed: boolean }>();
  const [deleting, setDeleting] = useState<Deletion & { trigger: HTMLElement | null }>();
  const [deleted, setDeleted] = useState("");
  const title = web ? "Recent boards" : "Local drafts";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const showingRecovery = drafts.some(draft => draft.kind === "recovery" && draft.key === current.key);

  const recent = drafts.filter(draft => draft.kind === "recovery" || !draft.removed);
  const removedLocal = drafts.filter(draft => draft.kind === "local" && draft.removed);

  async function confirmDeletion({ document, title }: Deletion) {
    try {
      await deleteLocalDraft(document.id, editor.imagesInUse);
    } catch {
      return { ok: false as const, message: "Couldn’t finish deleting this drawing from this profile. Try again." };
    }
    if (!current.cloud && current.id === document.id) editor.markDeleted();
    setChange(undefined);
    setDeleted(`“${title || "Untitled"}” was deleted. It can’t be restored.`);
    setDrafts(rows => rows.filter(row => row.id !== document.id));
    return { ok: true as const };
  }

  function closeDeletion(done: boolean) {
    const trigger = deleting?.trigger;
    setDeleting(undefined);
    requestAnimationFrame(() => (done || !trigger?.isConnected ? heading.current : trigger)?.focus());
  }

  function changeRecent(choice: RecentBoard, removed: boolean) {
    setError("");
    setDeleted("");
    try {
      setRemoved(choice, removed);
      const key = boardChoiceKey(choice);
      setDrafts(rows => rows.map(row => boardChoiceKey(row) === key ? { ...choice, removed } : row));
      setChange({ choice, removed });
    } catch {
      setError("Couldn’t update Recents in this profile. No drawings were changed.");
    }
  }

  async function show(remove?: RecentBoard) {
    if (dialog.current?.open) return;
    setError("");
    setChange(undefined);
    setDeleted("");
    setDrafts([]);
    setBusy(true);
    dialog.current?.showModal();
    heading.current?.focus();
    try {
      const rows = await list();
      setDrafts(rows);
      if (remove) {
        const choice = rows.find(row => boardChoiceKey(row) === boardChoiceKey(remove));
        if (choice && choice.kind !== "recovery" && !choice.removed) changeRecent(choice, true);
      }
    } catch {
      setError("Couldn’t read boards from this profile. Save a JSON copy before leaving this board.");
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(controls, () => ({ show: remove => void show(remove) }));
  useLayoutEffect(() => {
    if (change) (returnFocus.current ?? heading.current)?.focus();
  }, [change]);

  async function switchDraft(choice: BoardChoice) {
    heading.current?.focus();
    setBusy(true);
    setError("");
    try {
      await open(choice);
      dialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t open this draft.");
    } finally {
      setBusy(false);
    }
  }

  function row(draft: BoardChoice) {
    const active = draft.kind === "recovery" ? draft.key === current.key :
      !showingRecovery && draft.id === current.id && (draft.kind === "cloud") === current.cloud;
    const removed = draft.kind !== "recovery" && draft.removed;
    const corrupt = draft.kind === "local" && draft.revision === null;
    const detail = draft.kind === "cloud" ? "Cloud board" : draft.kind === "recovery" ? "Unsynced recovery draft" :
      `Local draft ${draft.number} · ${corrupt ? "Cannot open" : "Revision " + draft.revision}`;
    const key = boardChoiceKey(draft);
    const name = draft.title || "Untitled";
    const actions: MenuAction[] = [];
    if (draft.kind !== "recovery" && !removed) {
      actions.push({ label: "Remove from Recents", icon: <EyeOff />, disabled: busy, run: () => changeRecent(draft, true) });
    }
    if (draft.kind === "local") {
      actions.push({ label: "Delete drawing…", icon: <Trash2 />, danger: true, disabled: busy || corrupt,
        reason: corrupt ? "This version can’t read it, so it is kept. A newer version may open it." : undefined,
        run: trigger => setDeleting({ document: { kind: "local", id: draft.id }, title: draft.title, trigger, onScreen: active ? editor.board : undefined }) });
    }
    return (
      <li key={key}>
        <Button variant="ghost" className="draft-open" aria-current={active ? "true" : undefined}
          aria-label={removed && !corrupt ? `Reopen ${name} and return it to Recents` : undefined}
          disabled={(active && !removed) || corrupt || busy} onClick={() => switchDraft(draft)}>
          <span className="draft-title">{name}</span>
          {active && <span className="draft-current">Current</span>}
          <small>{detail}</small>
        </Button>
        <ActionMenu label={`Actions for ${name} (${detail})`} actions={actions}
          triggerRef={change && !change.removed && boardChoiceKey(change.choice) === key ? returnFocus : undefined} />
      </li>
    );
  }

  return (
    <>
      <Button role={compact ? "menuitem" : undefined} variant="ghost" className="drafts-trigger" aria-label={title} title={title}
        aria-haspopup="dialog" onClick={() => void show()}>
        <FolderClock /> <span>{web ? "Recent boards…" : compact ? "Local drafts…" : "Drafts"}</span>
      </Button>
      {createPortal(
        <dialog className="local-drafts" aria-labelledby="draft-heading" aria-describedby="draft-privacy"
          ref={dialog} onKeyDown={event => event.stopPropagation()}
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <div className="draft-heading">
            <h2 id="draft-heading" ref={heading} tabIndex={-1}>{title}</h2>
            <Button variant="ghost" aria-label={web ? "Close recent boards" : "Close drafts"} disabled={busy}
              onClick={() => dialog.current?.close()}><X /></Button>
          </div>
          <p id="draft-privacy">Removing a board only hides it from Recents in this profile. {web
            ? "Drawings, links and access stay unchanged."
            : "Your saved drawings stay unchanged."} Deleting is separate and permanent.</p>
          {error && <p role="alert">{error}</p>}
          <div className="draft-feedback">
            <div role="status">{change && (change.removed
              ? `“${change.choice.title || "Untitled"}” removed from Recents. Drawing kept.`
              : `“${change.choice.title || "Untitled"}” restored to Recents.`)}{deleted}</div>
            {change?.removed && <Button variant="secondary" ref={returnFocus} disabled={busy}
              aria-label={`Undo removal: ${change.choice.title || "Untitled"}`}
              onClick={() => changeRecent(change.choice, false)}>Undo</Button>}
          </div>
          {!busy && !error && !recent.length && <p>No recent boards.</p>}
          <ul aria-label="Recents" aria-busy={busy}>{recent.map(row)}</ul>
          {removedLocal.length > 0 && (
            <details className="draft-removed">
              <summary>Removed local drafts ({removedLocal.length})</summary>
              <p>These drawings are still saved in this profile. Reopen one to return it to Recents.</p>
              <ul aria-label="Removed local drafts">{removedLocal.map(row)}</ul>
            </details>
          )}
          {hosted && <HostedDocumentsAction hosted={hosted} />}
        </dialog>,
        document.body,
      )}
      {deleting && createPortal(
        <DeleteDrawing target={deleting} confirm={() => confirmDeletion(deleting)} close={closeDeletion} />, document.body)}
    </>
  );
}
