import { Copy, Eye, Link2, Link2Off, LockKeyhole, RefreshCw, Waypoints, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { boardService } from "./cloud";
import { localOrigin, mainOrigin } from "./desktop-request";
import { Button } from "../components/instrument/button";
import { AppearanceButton, useAppearance } from "./appearance";
import { sharing, type Published, type ImageUpload } from "./sharing";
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

type Progress = (upload?: ImageUpload) => void;

export function SharePanel({ board, close, save, progress }: {
  board: Board; close: () => void; save: () => void; progress: Progress;
}) {
  const desktop = isTauri() && !(import.meta.env.DEV && import.meta.env.VITE_BOARD_SERVICE_ORIGIN === "http://127.0.0.1:8791");
  const [session, setSession] = useState(desktop ? "checking" : "web");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  const connected = session.startsWith("http");
  const waiting = session === "waiting";

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    async function check() {
      const before = generation.current;
      const value = await invoke<string>("sharing_status").catch(() => "expired");
      if (!active || starting.current || before !== generation.current) return;
      pending.current = value === "waiting";
      if (!pending.current) setCode("");
      setSession(value);
    }
    void check();
    const timer = setInterval(check, 1000);
    return () => {
      active = false;
      clearInterval(timer);
      generation.current++;
      if (pending.current && !starting.current) void invoke("stop_sharing");
    };
  }, [desktop]);

  async function signIn() {
    const attempt = ++generation.current;
    starting.current = true;
    pending.current = true;
    setSession("waiting");
    setError("");
    try {
      const value = await invoke<string>("start_sharing");
      if (generation.current !== attempt) await invoke("stop_sharing");
      else setCode(value);
    } catch {
      pending.current = false;
      setSession("");
      setError("Could not open the browser. Check your default browser and try again.");
    } finally {
      starting.current = false;
    }
  }

  async function disconnect() {
    generation.current++;
    await invoke("stop_sharing");
    pending.current = false;
    setCode("");
    setSession("");
  }

  return (
    <aside className="surface share" aria-label="Sharing" onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") close();
    }}>
      <div className="share-row">
        <LockKeyhole size={16} />
        <strong>Share for review</strong>
        <Button autoFocus variant="ghost" aria-label="Close sharing" onClick={close}><X /></Button>
      </div>
      {session === "checking" ? <p role="status">Checking session…</p> : desktop && !connected ? <>
        <p role="status">{waiting ? "Waiting for your browser. Enter this code within two minutes:"
          : session === "expired" ? "Sharing session ended. Sign in again to manage links."
          : "Sign in through your browser to create or manage a review link."}</p>
        {code && <input className="pair-code" aria-label="Pairing code" readOnly value={code}
          onFocus={event => event.target.select()} />}
        <p>Signing in never publishes edits. Drawing and JSON files work without signing in.</p>
        {waiting
          ? <Button onClick={disconnect}>Cancel</Button>
          : <Button variant="primary" onClick={signIn}>{session === "expired" || error ? "Sign in again" : "Sign in"}</Button>}
        {error && <p role="alert">{error}</p>}
      </> : <>
        <ShareControls board={board} progress={progress} origin={connected ? session : undefined} />
        {connected && <div className="share-file">
          <span role="status">{session === localOrigin ? "Local session" : "Desktop connected"}</span>
          <Button variant="ghost" onClick={disconnect}>Sign out</Button>
        </div>}
      </>}
      <div className="share-file">
        <span>{board.nodes.some(node => node.assetId) ? "JSON excludes image data" : "Editable JSON"}</span>
        <Button variant="ghost" onClick={() => { close(); save(); }}>Save a copy</Button>
      </div>
    </aside>
  );
}

async function relay(body: string) {
  const reply = JSON.parse(await invoke<string>("sharing_request", { body }));
  return new Response(reply.body, { status: reply.status });
}

function ShareControls({ board, origin, progress }: { board: Board; origin?: string; progress: Progress }) {
  const access = () => sharing(board.id, origin ? boardService(origin, relay) : undefined);
  const [upload, setUpload] = useState<ImageUpload>();
  useEffect(() => {
    progress(upload);
    return () => progress(undefined);
  }, [upload, progress]);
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
    void run(() => access().active());
  }, [board.id, origin]);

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
    <>
      {published && <p className="share-row"><Link2 size={17} /> Read-only link</p>}
      <p>
        {origin === mainOrigin || location.origin === mainOrigin
          ? `Site access is owner-only. ${published ? "This link shows revision " + published.revision : "Create a read-only link to revision " + board.revision}.`
          : published
            ? "Anyone with site access and this link can view revision " + published.revision + "."
            : "Only you can edit. Create a link to let anyone with site access view revision " + board.revision + "."}
        {" "}Edits stay local until you publish updates.{board.nodes.some(node => node.notes) && " Section notes are included."}
      </p>
      {!published && blank && <p>Add a shape or name the board first.</p>}
      {published && !published.url.startsWith("https:") && <p>Local link · works on this computer only.</p>}
      <div className="share-actions">
        {(!published || changed) && (
          <Button variant="primary" disabled={busy || blank} onClick={() =>
            void run(() => access().publish(board, published, setUpload), published ? "Update published." : "Link ready.")
          }>
            {upload?.state === "failed" ? "Retry upload" : !published ? "Create link" : "Publish revision " + board.revision}
          </Button>
        )}
        {published && (
          <>
            <Button variant={changed ? "ghost" : "primary"} disabled={busy} onClick={() => copy(published.url)}>
              <Copy /> Copy link
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(async () => {
              await access().revoke();
              return null;
            }, "Link revoked. Previously opened copies may remain visible.")}>
              <Link2Off /> Revoke
            </Button>
          </>
        )}
      </div>
      {(message || busy) && <p role="status">{busy ? upload?.state === "uploading" ? "Uploading image…" : "Checking sharing…" : message}</p>}
      {error && <p role="alert">{error}</p>}
      {fallback && published && (
        <input aria-label="Review link" readOnly autoFocus onFocus={event => event.target.select()} value={published.url} />
      )}
    </>
  );
}
