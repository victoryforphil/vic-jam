import { Copy, Eye, Frame, Link2, Link2Off, LockKeyhole, RefreshCw, Waypoints, X } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { boardService } from "./cloud";
import { linkCopier } from "./copy-link";
import { localOrigin, mainOrigin } from "./desktop-request";
import { Button } from "../components/instrument/button";
import { AppearanceButton, useAppearance } from "./appearance";
import { sectionLink, sharing, type Published, type ImageUpload } from "./sharing";
import type { Board, BoardNode } from "./model";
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

// The grant opened the whole board. This only says where the link points.
export function LinkTarget({ target, revision, fitTarget, fitBoard }: {
  target?: BoardNode; revision: number; fitTarget: () => void; fitBoard: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (target) return (
    <div className="surface link-target" role="group" aria-label="Linked section">
      <Button variant="ghost" title="Return to the linked section" onClick={fitTarget}>
        <Frame /> <span>{target.label || "Section"}</span>
      </Button>
      <Button variant="ghost" onClick={fitBoard}>Whole board</Button>
    </div>
  );
  if (dismissed) return null;
  return (
    <div className="surface link-target">
      <p role="status">The linked section isn’t in revision {revision}. Showing the whole board.</p>
      <Button variant="ghost" aria-label="Dismiss" onClick={() => setDismissed(true)}><X /></Button>
    </div>
  );
}

type Progress = (upload?: ImageUpload) => void;

export function SharePanel({ board, section, copyNow, close, save, progress }: {
  board: Board; section?: BoardNode; copyNow: boolean; close: () => void; save: () => void; progress: Progress;
}) {
  const desktop = isTauri() && !(import.meta.env.DEV && import.meta.env.VITE_BOARD_SERVICE_ORIGIN === "http://127.0.0.1:8791");
  const [session, setSession] = useState(desktop ? "checking" : "web");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  // Copy only as the direct result of the menu command, never after a later sign-in.
  const copyIntent = useRef(copyNow);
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
      if (!value.startsWith("http")) copyIntent.current = false;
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
      {section && <p className="share-row share-section"><Frame size={16} /> <strong>{section.label || "Section"}</strong></p>}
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
        <ShareControls board={board} section={section} copyIntent={copyIntent} progress={progress} origin={connected ? session : undefined} />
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

function ShareControls({ board, section, copyIntent, origin, progress }: {
  board: Board; section?: BoardNode; copyIntent: RefObject<boolean>; origin?: string; progress: Progress;
}) {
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
  const [fallback, setFallback] = useState("");
  const [copied, setCopied] = useState<"board" | "section">("board");
  const [copier] = useState(() => linkCopier(url => navigator.clipboard.writeText(url)));
  const turn = useRef(0);

  async function run(action: () => Promise<Published | null>, success = "") {
    const current = ++turn.current;
    copier.cancel();
    setBusy(true);
    setMessage("");
    setError("");
    setFallback("");
    setCopied("board");
    try {
      const next = await action();
      if (current !== turn.current) return;
      setPublished(next);
      setMessage(success);
      return next;
    } catch (reason) {
      if (current === turn.current) setError(reason instanceof Error ? reason.message : "Unable to change sharing.");
    } finally {
      if (current === turn.current) setBusy(false);
    }
  }

  useEffect(() => {
    const checked = run(() => access().active());
    if (copyIntent.current && section) {
      const { id } = section;
      void copy(checked.then(next => next?.sections.includes(id) ? sectionLink(next.url, id) : undefined), "section");
    }
    copyIntent.current = false;
    return () => {
      turn.current++;
      copier.cancel();
    };
  }, [board.id, origin]);

  // Copies and feedback belong to the section they named. Focus can select another while Share is open.
  useEffect(() => () => {
    copier.cancel();
    setMessage("");
    setFallback("");
  }, [section?.id]);

  async function copy(url: string | Promise<string | undefined>, kind: "board" | "section") {
    setFallback("");
    const result = await copier.copy(url);
    if (!result) return;
    setCopied(kind);
    setMessage(!result.ok ? "Select and copy the link below."
      : kind === "section" ? "Section link copied." : "Board link copied.");
    setFallback(result.ok ? "" : result.url);
  }

  const blank = !board.nodes.length && !board.revision;
  const changed = published && published.revision !== board.revision;
  const linkable = published && section && published.sections.includes(section.id);
  const feedback = <>
    {(message || busy) && <p role="status">{busy ? upload?.state === "uploading" ? "Uploading image…" : "Checking sharing…" : message}</p>}
    {fallback && (
      <input key={fallback} aria-label="Review link" readOnly autoFocus onFocus={event => event.target.select()} value={fallback} />
    )}
  </>;
  return (
    <>
      {section && (published || !busy && !error) && <div className="share-target">
        <p>
          {linkable ? "The link opens at this section. Reviewers can still see the whole board."
            : published ? `This section isn’t in revision ${published.revision}. Publish revision ${board.revision} to link to it.`
            : "Create a read-only link to the board first. Then copy one that opens at this section."}
        </p>
        {linkable && <Button autoFocus variant="primary" disabled={busy} onClick={() => copy(sectionLink(published.url, section.id), "section")}>
          <Copy /> Copy link to section
        </Button>}
        {copied === "section" && feedback}
      </div>}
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
          <Button variant={linkable ? "ghost" : "primary"} disabled={busy || blank} onClick={() =>
            void run(() => access().publish(board, published, setUpload), published ? "Update published." : "Link ready.")
          }>
            {upload?.state === "failed" ? "Retry upload" : !published ? "Create link" : "Publish revision " + board.revision}
          </Button>
        )}
        {published && (
          <>
            <Button variant={changed || linkable ? "ghost" : "primary"} disabled={busy}
              onClick={() => copy(published.url, "board")}>
              <Copy /> {section ? "Copy board link" : "Copy link"}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void run(async () => {
              await access().revoke();
              return null;
            }, "Link revoked, along with its section links. Previously opened copies may remain visible.")}>
              <Link2Off /> Revoke
            </Button>
          </>
        )}
      </div>
      {copied === "board" && feedback}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
