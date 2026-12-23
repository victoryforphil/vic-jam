import { Copy, Eye, Frame, Link2Off, NotebookText, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { boardService } from "./cloud";
import { linkCopier } from "./copy-link";
import { DesktopSignIn, DesktopSignOut, siteName, useDesktopSession } from "./desktop-account";
import { mainOrigin } from "./desktop-request";
import { desktopSession } from "./desktop-session";
import { AppMark } from "../components/app-mark";
import { Button } from "../components/instrument/button";
import { AppearanceButton, type AppearanceSettings } from "./appearance";
import { sectionLink, sharing, type Published, type ImageUpload } from "./sharing";
import { noteName } from "./board-note";
import type { Board, BoardNode } from "./model";
import "./share.css";

export function ReviewBar({ board, appearance }: { board: Board; appearance: AppearanceSettings }) {
  return (
    <header className="surface filebar">
      <span className="brand"><AppMark surface={appearance.resolved} /> Vic Jam</span>
      <strong className="review-title">{board.title}</strong>
      <Eye size={16} /> View only
      <Button variant="ghost" aria-label="Refresh shared board" onClick={() => location.reload()}>
        <RefreshCw /> <span>Refresh</span>
      </Button>
      <AppearanceButton {...appearance} />
    </header>
  );
}

const targetKind = (node: BoardNode) => node.type === "note" ? "note" : "section";
const targetName = (node: BoardNode) => node.type === "note" ? noteName(node) : node.label || "Section";

// The grant opened the whole board. This only says where the link points.
export function LinkTarget({ target, revision, fitTarget, fitBoard }: {
  target?: BoardNode; revision: number; fitTarget: () => void; fitBoard: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (target) return (
    <div className="surface link-target" role="group" aria-label={`Linked ${targetKind(target)}`}>
      <Button variant="ghost" title={`Return to the linked ${targetKind(target)}`} onClick={fitTarget}>
        {target.type === "note" ? <NotebookText /> : <Frame />} <span>{targetName(target)}</span>
      </Button>
      <Button variant="ghost" onClick={fitBoard}>Whole board</Button>
    </div>
  );
  if (dismissed) return null;
  return (
    <div className="surface link-target">
      <p role="status">The linked item isn’t in revision {revision}. Showing the whole board.</p>
      <Button variant="ghost" aria-label="Dismiss" onClick={() => setDismissed(true)}><X /></Button>
    </div>
  );
}

type Progress = (upload?: ImageUpload) => void;

function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

/** The shell of the Share dialogs: one layout, and one way to close by button, Escape or a click outside. */
export function ShareDialog({ title, closeLabel = "Close sharing", close, children }: {
  title: string; closeLabel?: string; close: () => void; children: (dismiss: () => void) => ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  function dismiss() {
    dialog.current?.close();
    close();
  }

  return (
    <dialog ref={dialog} className="surface share" aria-labelledby={id}
      onCancel={event => { event.preventDefault(); dismiss(); }}
      onKeyDown={event => event.stopPropagation()}
      onPointerDown={event => { pressedBackdrop.current = isBackdrop(event); }}
      onClick={event => {
        if (pressedBackdrop.current && isBackdrop(event)) dismiss();
        pressedBackdrop.current = false;
      }}>
      <header className="share-header share-row">
        <h2 id={id}>{title}</h2>
        <Button variant="ghost" iconOnly icon={<X />} aria-label={closeLabel} onClick={dismiss} />
      </header>
      <div className="share-body">{children(dismiss)}</div>
    </dialog>
  );
}

export function SharePanel({ board, section, copyNow, close, save, progress }: {
  board: Board; section?: BoardNode; copyNow: boolean; close: () => void; save: () => void; progress: Progress;
}) {
  const desktop = isTauri() && !(import.meta.env.DEV && import.meta.env.VITE_BOARD_SERVICE_ORIGIN === "http://127.0.0.1:8791");
  const { phase, origin } = useDesktopSession();
  const connected = desktop && phase === "connected";
  // Copy only as the direct result of the menu command, never after a later sign-in.
  const copyIntent = useRef(copyNow);
  useEffect(() => {
    if (desktop && !["checking", "verifying", "connected"].includes(phase)) copyIntent.current = false;
  }, [desktop, phase]);

  return (
    <ShareDialog title="Share" close={close}>{dismiss => <>
      <h3>Review link</h3>
      {desktop && !connected ? <DesktopSignIn
        intro="Sign in through your browser to manage review links. Signing in doesn’t publish your draft."
        ended="Session ended. Your draft is still local. Sign in again to check the review link." /> : <>
        <ShareControls board={board} section={section} copyIntent={copyIntent} progress={progress} origin={connected ? origin : undefined} />
        {connected && <div className="share-file">
          <p role="status">Connected to {siteName(origin)}</p>
          <DesktopSignOut />
        </div>}
      </>}
      <div className="share-file share-row">
        <span>{board.nodes.some(node => node.assetId) ? "JSON excludes images" : "Editable JSON"}</span>
        <Button variant="ghost" onClick={() => { dismiss(); save(); }}>Save a copy</Button>
      </div>
    </>}</ShareDialog>
  );
}

function ShareControls({ board, section, copyIntent, origin, progress }: {
  board: Board; section?: BoardNode; copyIntent: RefObject<boolean>; origin?: string; progress: Progress;
}) {
  const access = () => sharing(board.id, origin ? boardService(origin, desktopSession().relay) : undefined);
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
  const [copier] = useState(() => linkCopier(url => navigator.clipboard.writeText(url)));
  const turn = useRef(0);
  const actions = useRef<HTMLDivElement>(null);

  async function run(action: () => Promise<Published | null>, success = "") {
    const current = ++turn.current;
    copier.cancel();
    setBusy(true);
    setMessage("");
    setError("");
    setFallback("");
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
      void copy(checked.then(next => next?.targets.includes(id) ? sectionLink(next.url, id) : undefined), targetKind(section));
    }
    copyIntent.current = false;
    return () => {
      turn.current++;
      copier.cancel();
    };
  }, [board.id, origin]);

  async function copy(url: string | Promise<string | undefined>, kind: "board" | "section" | "note") {
    setMessage("");
    setFallback("");
    const result = await copier.copy(url);
    if (!result) return;
    setMessage(!result.ok ? "Copy the review link from this field."
      : kind === "section" ? "Section review link copied." : kind === "note" ? "Note review link copied." : "Review link copied.");
    setFallback(result.ok ? "" : result.url);
  }

  const blank = !board.nodes.length && !board.revision;
  const changed = published && published.revision !== board.revision;
  const linkable = published && section && published.targets.includes(section.id);
  return (
    <>
      <p>
        Anyone with site access and the link can view revision {published?.revision ?? board.revision}. They can’t edit.
        {board.nodes.some(node => node.notes) && (board.nodes.some(node => node.type === "note") ? " Includes notes." : " Includes section notes.")}
      </p>
      {(origin === mainOrigin || location.origin === mainOrigin) && <p>Site access is owner-only.</p>}
      {published && !published.url.startsWith("https:") && <p>Local link · works on this computer only.</p>}
      {!published && blank && <p>Add a shape or name the board first.</p>}
      <div ref={actions} className="share-actions">
        {(!published || changed) && (
          <Button variant="primary" disabled={busy || blank} onClick={() =>
            void run(() => access().publish(board, published, setUpload), published ? "Update published." : "Link ready.")
          }>
            {upload?.state === "failed" ? "Retry upload" : !published ? "Create review link" : "Publish revision " + board.revision}
          </Button>
        )}
        {published && <Button variant={changed ? "ghost" : "primary"} disabled={busy} icon={<Copy />}
          onClick={() => copy(published.url, "board")}>Copy review link</Button>}
      </div>
      {section && <div className="share-target">
        <h4 className="share-row">{section.type === "note" ? <NotebookText size={16} aria-hidden="true" /> : <Frame size={16} aria-hidden="true" />}<span>{targetName(section)}</span></h4>
        <p>{section.type === "note" ? "Note" : "Section"} links open here, but reviewers can still see the whole board.</p>
        {linkable ? <Button variant="secondary" disabled={busy} icon={<Copy />}
          onClick={() => copy(sectionLink(published.url, section.id), targetKind(section))}>Copy {targetKind(section)} review link</Button>
          : published && <p>Publish revision {board.revision} to link to this {targetKind(section)}.</p>}
      </div>}
      {published && <Button variant="ghost" disabled={busy} icon={<Link2Off />} onClick={async event => {
        const button = event.currentTarget;
        await run(async () => {
          await access().revoke();
          return null;
        }, "Link revoked, including section and note links. Already-open copies may stay visible.");
        // This button is disabled while it runs and gone after success.
        requestAnimationFrame(() => {
          if (document.activeElement !== button && document.activeElement !== document.body) return;
          (button.isConnected ? button : actions.current?.querySelector<HTMLButtonElement>("button:enabled"))?.focus();
        });
      }}>Revoke review link</Button>}
      {(message || busy) && <p role="status">{busy ? upload?.state === "uploading" ? "Uploading image…" : "Checking sharing…" : message}</p>}
      {fallback && <input aria-label="Review link URL" readOnly onFocus={event => event.currentTarget.select()} value={fallback} />}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
