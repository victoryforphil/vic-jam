import { useLayoutEffect, useRef, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { Button } from "../components/instrument/button";
import { readDocument, type DocumentRef } from "./document-source";
import { boardFiles } from "./files";
import type { Board } from "./model";
import { sharing } from "./sharing";
import "./delete-drawing.css";

export type Deletion = {
  document: DocumentRef;
  title: string;
  /** Unsynced edits to this cloud drawing are waiting on this device. */
  unsynced?: boolean;
  /** For a recovery copy: whether its cloud drawing is deleted, still there, or was never made. */
  cloud?: "deleted" | "kept" | "never";
  /** The drawing as it is on screen, when it is the open one. */
  onScreen?: () => Board;
};
type Outcome = { ok: true } | { ok: false; message: string };

// The one place a drawing is permanently deleted from. It names the drawing, says who is affected and never
// closes or changes the list until the deletion is confirmed. Cancel has the first focus.
export function DeleteDrawing({ target, confirm, close }: {
  target: Deletion;
  confirm: () => Promise<Outcome>;
  close: (deleted: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copy, setCopy] = useState("");
  const { document, unsynced } = target;
  const title = target.title || "Untitled";
  const [reviewed] = useState(() => {
    try { return document.kind === "local" && sharing(document.id).hasLink(); } catch { return false; }
  });
  const action = document.kind === "cloud" ? "Delete for everyone" : document.kind === "local" ? "Delete drawing" : target.cloud === "deleted" ? "Delete recovery copy" : "Discard edits";

  useLayoutEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);

  function finish(deleted: boolean) {
    dialog.current?.close();
    close(deleted);
  }

  async function saveCopy() {
    setCopy("Preparing a copy…");
    try {
      const saved = await boardFiles.download(target.onScreen?.() ?? await readDocument(document));
      setCopy(saved ? "JSON copy ready. Pictures aren’t included in it." : "No copy was saved.");
    } catch {
      setCopy("Couldn’t save a copy. Nothing was deleted.");
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    const result = await confirm();
    if (result.ok) return finish(true);
    setBusy(false);
    setError(result.message);
  }

  return (
    <dialog ref={dialog} className="local-drafts delete-drawing" role="alertdialog" aria-labelledby="delete-heading" aria-describedby="delete-impact"
      aria-busy={busy} onKeyDown={event => {
        event.stopPropagation();
        // Browsers may close a dialog on a second Escape even when its cancel event is refused.
        if (event.key === "Escape" && busy) event.preventDefault();
      }}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) finish(false); }}>
      <h2 id="delete-heading">{document.kind !== "recovery" ? "Delete" : target.cloud === "deleted" ? "Delete the recovery copy of" : "Discard the unsynced edits to"} “{title}”?</h2>
      <div id="delete-impact">
        {document.kind === "cloud" ? <>
          <p><strong>This deletes the drawing for everyone and can’t be undone.</strong></p>
          <ul>
            <li>Anyone signed in to this site who has its link can open and edit it now. They all lose it.</li>
            <li>Review links to it stop working.</li>
            <li>It shows as “Deleted” in other people’s My documents.</li>
            {unsynced && <li>Your unsynced changes stay on this device as a recovery copy.</li>}
          </ul>
          <p>To only take it off your own list, cancel and choose <strong>Remove from my documents</strong>.</p>
        </> : document.kind === "local" ? <>
          <p><strong>This deletes the drawing and its earlier version from this browser profile. It can’t be undone.</strong></p>
          <p>Pictures used by no other drawing here are deleted too.</p>
          {reviewed && <p>You shared a review link to this draft. The shared copy is not deleted and the link keeps working. To stop it, cancel, open the draft, and revoke the link in Share.</p>}
        </> : target.cloud !== "deleted" ? <>
          <p><strong>These edits never reached the cloud. Discarding them loses them for good, and can’t be undone.</strong></p>
          <p>{target.cloud === "never" ? "This drawing was never saved to the cloud, so this is its only copy." : "The cloud drawing stays as it is."}</p>
        </> : <p><strong>The cloud drawing is already deleted. This also deletes your edits that never saved, and can’t be undone.</strong></p>}
      </div>
      <div className="delete-copy">
        <Button variant="secondary" icon={<Download />} disabled={busy} onClick={() => void saveCopy()}>Save a JSON copy first</Button>
        <span role="status">{copy}</span>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="delete-actions">
        <Button ref={cancel} variant="ghost" disabled={busy} onClick={() => finish(false)}>Cancel</Button>
        <Button variant="danger" icon={<Trash2 />} loading={busy ? true : undefined} onClick={() => void remove()}>{busy ? action === "Discard edits" ? "Discarding…" : "Deleting…" : action}</Button>
      </div>
    </dialog>
  );
}
