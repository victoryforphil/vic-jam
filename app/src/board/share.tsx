import { Copy, Eye, Link2, Link2Off, LockKeyhole, RefreshCw, Waypoints, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../components/instrument/button";
import { AppearanceButton, useAppearance } from "./appearance";
import { sharing, type Published } from "./sharing";
import type { Board } from "./model";
import "./share.css";

export function ReviewBar({ board }: { board: Board }) {
  const appearance = useAppearance();
  return (
    <header className="surface filebar">
      <span className="brand"><Waypoints size={21} /> Vic Jam</span>
      <strong className="review-title">{board.title}</strong>
      <Eye size={16} /> View only
      <Button variant="ghost" aria-label="Refresh shared board" onClick={() => location.reload()}>
        <RefreshCw /> <span>Refresh</span>
      </Button>
      <AppearanceButton {...appearance} />
    </header>
  );
}

export function SharePanel({ board, close, save }: { board: Board; close: () => void; save: () => void }) {
  const [published, setPublished] = useState<Published | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [fallback, setFallback] = useState(false);

  async function run(action: () => Promise<Published | null>, success = "") {
    setBusy(true);
    setMessage("");
    setError("");
    setFallback(false);
    try {
      setPublished(await action());
      setMessage(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to change sharing.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run(() => sharing(board.id).active());
  }, [board.id]);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied.");
    } catch {
      setFallback(true);
      setMessage("Select and copy the link below.");
    }
  }

  const blank = !board.nodes.length && !board.revision;
  const changed = published && published.revision !== board.revision;
  return (
    <aside className="surface share" aria-label="Sharing" onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") close();
    }}>
      <div className="share-row">
        {published ? <Link2 size={17} /> : <LockKeyhole size={16} />}
        <strong>{published ? "Read-only link" : "Share for review"}</strong>
        <Button variant="ghost" aria-label="Close sharing" onClick={close}><X /></Button>
      </div>
      <p>
        {published
          ? "Anyone with site access and this link can view revision " + published.revision + "."
          : "Only you can edit. Create a link to let anyone with site access view revision " + board.revision + "."}
        {" "}Edits stay local until you publish updates.
      </p>
      {!published && blank && <p>Add a shape or name the board first.</p>}
      {published && !published.url.startsWith("https:") && <p>Local link · works on this computer only.</p>}
      <div className="share-actions">
        {(!published || changed) && (
          <Button variant="primary" disabled={busy || blank} onClick={() =>
            void run(() => sharing(board.id).publish(board, published), published ? "Update published." : "Link ready.")
          }>
            {!published ? "Create link" : "Publish revision " + board.revision}
          </Button>
        )}
        {published && (
          <>
            <Button variant={changed ? "ghost" : "primary"} disabled={busy} onClick={() => copy(published.url)}>
              <Copy /> Copy link
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(async () => {
              await sharing(board.id).revoke();
              return null;
            }, "Link revoked. Previously opened copies may remain visible.")}>
              <Link2Off /> Revoke
            </Button>
          </>
        )}
      </div>
      {(message || busy) && <p role="status">{busy ? "Checking sharing…" : message}</p>}
      {error && <p role="alert">{error}</p>}
      {fallback && published && (
        <input aria-label="Review link" readOnly autoFocus onFocus={event => event.target.select()} value={published.url} />
      )}
      <div className="share-file">
        <span>Editable JSON</span>
        <Button variant="ghost" onClick={() => { close(); save(); }}>Save a copy</Button>
      </div>
    </aside>
  );
}
