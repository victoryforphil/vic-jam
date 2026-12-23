import { AlertTriangle, Cloud, CloudOff, FolderClock, HardDrive, KeyRound, Pencil, Plus, RefreshCw, X } from "lucide-react";
import {
  useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type FormEvent, type Ref,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/instrument/button";
import { EmptyState } from "../components/instrument/empty-state";
import { Select, TextInput } from "../components/instrument/fields";
import { Notice } from "../components/instrument/notice";
import { libraryController, type Row } from "./library-controller";
import { libraryService } from "./library-client";
import { RegistrationNotice } from "./registration-notice";
import { libraryLimits, type LibrarySort } from "./library-model";
import { fullTime, whenText } from "./library-time";
import { boardChoiceKey, type BoardChoice, type DraftControls, type RecentBoard } from "./local-drafts";
import { webBoardStore } from "./web-board-store";
import "./local-drafts.css";
import "./documents.css";

type Props = {
  current: { id: string; cloud: boolean; key?: string };
  /** Browser recents, local drafts and unsynced recovery drafts for this profile. */
  list: () => Promise<BoardChoice[]>;
  open: (choice: BoardChoice) => Promise<void>;
  setRemoved: (choice: RecentBoard, removed: boolean) => void;
  onNew: () => void;
  controls?: Ref<DraftControls>;
  compact: boolean;
  /** The /documents route: the same library as a page, loaded on arrival, with no board behind it. */
  page?: boolean;
};

const sortLabels: { value: LibrarySort; label: string }[] = [
  { value: "opened", label: "Last opened" },
  { value: "edited", label: "Last edited" },
  { value: "title", label: "Title A–Z" },
];

export function MyDocuments({ current, list, open, setRemoved, onNew, controls, compact, page = false }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  // A page has no dialog to open or close, so these do nothing there.
  const isOpen = () => !page && !!dialog.current?.open;
  const closeDialog = () => { if (!page) dialog.current?.close(); };
  const heading = useRef<HTMLHeadingElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const [device, setDevice] = useState<BoardChoice[]>([]);
  const [deviceError, setDeviceError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string }>();
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const library = useMemo(() => {
    const store = () => webBoardStore();
    return libraryController({
      service: libraryService(), storage: localStorage, origin: location.origin,
      browserRecents: () => { try { return store().recents(); } catch { return []; } },
      clearBrowserRecents: () => store().clearRecents(),
    });
  }, []);
  const view = useSyncExternalStore(library.subscribe, library.state);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  async function loadDevice() {
    setDeviceError("");
    try {
      setDevice(await list());
    } catch {
      setDeviceError("Couldn’t read boards from this profile. Save a JSON copy before leaving this board.");
    }
  }

  async function show(remove?: RecentBoard) {
    if (isOpen()) return;
    setError("");
    setEditing(undefined);
    setQuery("");
    setNow(Date.now());
    library.dismiss();
    if (!page) dialog.current?.showModal();
    heading.current?.focus();
    const loaded = library.load({ query: "" });
    await loadDevice();
    await loaded;
    if (remove?.kind === "cloud") void removeRow(remove.id, remove.title);
  }
  useImperativeHandle(controls, () => ({ show: remove => void show(remove) }));

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (page) void show(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (view.notice?.undo) undoButton.current?.focus();
  }, [view.notice]);

  // Search runs on the server (all pages); the same filter runs on the saved list when offline.
  function search(value: string) {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void library.load({ query: value }), 220);
  }

  async function removeRow(id: string, title: string) {
    await library.remove(id);
    if (!library.state().rows.some(row => row.id === id) && !library.state().errors[id]) {
      try { setRemoved({ kind: "cloud", id, title }, true); } catch { /* Browser recents are optional. */ }
    }
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const id = editing.id;
    if (await library.rename(id, editing.value)) {
      setEditing(undefined);
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>(`[data-doc="${id}"] .doc-open`)?.focus());
    }
  }

  async function submitLink(event: FormEvent) {
    event.preventDefault();
    setLinkError("");
    const result = await library.addLink(link);
    if (result.ok) setLink("");
    else setLinkError(result.message);
  }

  async function choose(choice: BoardChoice) {
    heading.current?.focus();
    setBusy(true);
    setError("");
    try {
      await open(choice);
      closeDialog();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t open this document.");
    } finally {
      setBusy(false);
    }
  }

  const unsynced = new Set(device.flatMap(row => row.kind === "recovery" ? [row.id] : []));
  const recovery = device.filter(row => row.kind === "recovery");
  const local = device.filter(row => row.kind === "local" && !row.removed);
  const removedLocal = device.filter(row => row.kind === "local" && row.removed);
  const browserCloud = device.filter((row): row is Extract<BoardChoice, { kind: "cloud" }> => row.kind === "cloud" && !row.removed);
  const showBrowserCloud = (view.phase === "error" || (view.phase === "offline" && !view.fromCache)) && browserCloud.length > 0;
  const loading = view.phase === "loading";
  const live = view.phase === "ready" || (view.phase === "offline" && view.fromCache);
  const searching = view.query.trim() !== "";

  function cloudRow(row: Row) {
    const isCurrent = current.cloud && current.id === row.id;
    const name = row.title || "Untitled";
    const pending = unsynced.has(row.id);
    const rowError = view.errors[row.id];
    const renaming = editing?.id === row.id;
    return (
      <li key={row.id} data-doc={row.id} data-unavailable={row.unavailable || undefined} aria-busy={!!row.busy}>
        {renaming ? (
          <form className="doc-rename" onSubmit={submitRename}>
            <TextInput label={`New title for ${name}`} hideLabel autoFocus value={editing!.value} maxLength={libraryLimits.title}
              onChange={value => setEditing({ id: row.id, value })}
              onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setEditing(undefined); } }} />
            <Button variant="primary" type="submit" loading={row.busy === "rename" ? true : undefined}>Save</Button>
            <Button variant="ghost" onClick={() => { library.dismiss(); setEditing(undefined); }}>Cancel</Button>
          </form>
        ) : (
          <>
            <Button variant="ghost" className="doc-open" aria-current={isCurrent ? "true" : undefined}
              disabled={isCurrent || busy || !!row.busy}
              aria-label={`Open ${name}${row.unavailable ? " (unavailable)" : ""}`}
              onClick={() => void choose({ kind: "cloud", id: row.id, title: row.title })}>
              <span className="doc-title">{name}</span>
              {isCurrent && <span className="doc-badge">Current</span>}
              <span className="doc-meta">
                <span title={fullTime(row.openedAt)}>Opened {whenText(row.openedAt, now)}</span>
                <span title={fullTime(row.editedAt)}>Edited {whenText(row.editedAt, now)}</span>
              </span>
              {pending && <span className="doc-flag" data-tone="caution"><CloudOff aria-hidden="true" />Unsynced changes on this device</span>}
              {row.unavailable && <span className="doc-flag" data-tone="warning"><AlertTriangle aria-hidden="true" />Unavailable: not found or no editing access</span>}
            </Button>
            <div className="doc-actions">
              {!row.unavailable && !isCurrent && !pending && (
                <Button variant="ghost" icon={<Pencil />} disabled={busy || !!row.busy || !live || view.fromCache}
                  aria-label={`Rename ${name}`} onClick={() => { library.dismiss(); setEditing({ id: row.id, value: row.title }); }}>Rename</Button>
              )}
              <Button variant="ghost" loading={row.busy === "remove" ? true : undefined} disabled={busy || !!row.busy || view.fromCache}
                aria-label={`Remove from my documents: ${name}`} title="Hides it from your list only. The document is kept."
                onClick={() => void removeRow(row.id, row.title)}>Remove</Button>
            </div>
          </>
        )}
        {rowError && <p className="doc-error" role="alert">{rowError}</p>}
      </li>
    );
  }

  function deviceRow(row: BoardChoice) {
    const active = row.kind === "recovery" ? row.key === current.key : !current.cloud && row.id === current.id && row.kind === "local";
    const removed = row.kind === "local" && row.removed;
    const corrupt = row.kind === "local" && row.revision === null;
    const detail = row.kind === "recovery" ? "Unsynced recovery draft · edits not yet in the cloud"
      : row.kind === "local" ? `Local draft ${row.number} · ${corrupt ? "Cannot open" : "Revision " + row.revision}` : "";
    const name = row.title || "Untitled";
    return (
      <li key={boardChoiceKey(row)}>
        <Button variant="ghost" className="doc-open" aria-current={active ? "true" : undefined} disabled={(active && !removed) || corrupt || busy}
          aria-label={removed && !corrupt ? `Reopen ${name} and return it to Recents` : undefined}
          onClick={() => void choose(row)}>
          <span className="doc-title">{name}</span>
          {active && <span className="doc-badge">Current</span>}
          <span className="doc-meta"><span>{detail}</span></span>
        </Button>
        {row.kind === "local" && !removed && (
          <div className="doc-actions">
            <Button variant="ghost" disabled={busy} aria-label={`Remove from Recents: ${name} (${detail})`}
              title="Hides it from this list. The draft stays in this browser."
              onClick={() => { setRemoved(row, true); void loadDevice(); }}>Hide</Button>
          </div>
        )}
      </li>
    );
  }

  const Title = page ? "h1" : "h2";
  const content = (
    <>
          <div className="docs-head">
            <Title id="docs-heading" ref={heading} tabIndex={-1}>My documents</Title>
            <Button variant="primary" icon={<Plus />} disabled={busy} onClick={() => { onNew(); closeDialog(); }}>New document</Button>
            {!page && <Button variant="ghost" iconOnly icon={<X />} aria-label="Close My documents" disabled={busy} onClick={closeDialog} />}
          </div>
          {error && <p role="alert" className="doc-error">{error}</p>}
          <RegistrationNotice onRetried={() => void library.load()} />

          <section className="docs-group" aria-labelledby="docs-cloud">
            <header className="docs-group-head">
              <h3 id="docs-cloud"><Cloud aria-hidden="true" /> Cloud documents{live && <span className="docs-count">{view.total}</span>}</h3>
              <span className="docs-sync" role="status">
                {loading ? "Loading…" : live && view.syncedAt ? (
                  <>{view.fromCache ? "Last synced" : "Synced"} <time dateTime={new Date(view.syncedAt).toISOString()}>{new Date(view.syncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></>
                ) : null}
              </span>
              <Button variant="ghost" icon={<RefreshCw />} loading={loading ? true : undefined} aria-label="Reload My documents"
                onClick={() => { setNow(Date.now()); library.dismiss(); void library.load(); }}>{view.phase === "ready" ? "Refresh" : "Retry"}</Button>
            </header>
            <p className="docs-note">Saved to your account and shared across your devices. Removing only hides a document from this list.</p>

            {view.phase === "signin" && (
              <Notice tone="caution" title="Sign in again to see My documents" icon={<KeyRound />}
                actions={<Button variant="secondary" onClick={() => page ? location.reload() : window.open("/", "_blank", "noopener")}>Sign in again</Button>}>
                {page
                  ? "Your session ended. Sign in again to load this page. Drafts on this device are not affected."
                  : "Your session ended. Sign in in the new tab, then choose Retry. Edits and drafts in this tab stay on this device."}
              </Notice>
            )}
            {(view.phase === "offline" || (view.phase === "error")) && (
              <Notice tone="caution" title={view.fromCache ? "Offline or unreachable" : "My documents is unreachable"} icon={<CloudOff />}>
                {view.message} Local drafts below still work.
              </Notice>
            )}

            {view.phase !== "signin" && (
              <div className="docs-tools">
                <TextInput label="Search documents" hideLabel type="search" placeholder="Search titles" value={query} maxLength={libraryLimits.query}
                  onChange={search} disabled={!live && !loading} />
                <Select label="Sort by" hideLabel size="md" value={view.sort} disabled={!live}
                  options={sortLabels} onChange={value => void library.load({ sort: value as LibrarySort })} />
              </div>
            )}

            <div className="docs-announce" role="status">
              {view.notice && <>
                <span>{view.notice.text}</span>
                {view.notice.undo && <Button variant="secondary" ref={undoButton} aria-label={`Undo removal: ${view.notice.undo.title}`}
                  onClick={() => void library.undo()}>Undo</Button>}
              </>}
            </div>

            {loading && <EmptyState state="loading" title="Loading your documents" detail="Looking up your cloud documents." />}
            {view.phase === "ready" && !view.rows.length && !searching && (
              <EmptyState title="No cloud documents yet" icon={<Cloud />}
                detail="Documents you create or open while signed in appear here on every device. Add one below by its link, or start a new one."
                action={<Button variant="primary" icon={<Plus />} onClick={() => { onNew(); closeDialog(); }}>New document</Button>} />
            )}
            {live && !view.rows.length && searching && (
              <EmptyState title="No documents match" detail={<>Nothing in your cloud documents matches “{view.query}”.</>}
                action={<Button variant="secondary" onClick={() => { setQuery(""); void library.load({ query: "" }); }}>Clear search</Button>} />
            )}
            {view.rows.length > 0 && <ul className="docs-list" aria-label="Cloud documents" aria-busy={view.loadingMore}>{view.rows.map(cloudRow)}</ul>}
            {view.hasMore && <Button variant="secondary" className="docs-more" loading={view.loadingMore ? true : undefined}
              onClick={() => void library.more()}>Show more ({view.total - view.rows.length})</Button>}
            {showBrowserCloud && (
              <>
                <h4 className="docs-sub">Opened in this browser</h4>
                <ul className="docs-list" aria-label="Cloud boards opened in this browser">{browserCloud.map(row => (
                  <li key={row.id}><Button variant="ghost" className="doc-open" disabled={busy} onClick={() => void choose(row)}>
                    <span className="doc-title">{row.title || "Untitled"}</span>
                    <span className="doc-meta"><span>Cloud board · saved in this browser only</span></span></Button></li>
                ))}</ul>
              </>
            )}

            {view.phase === "ready" && (
              <details className="docs-add">
                <summary>Add documents</summary>
                <form onSubmit={submitLink} className="docs-link">
                  <TextInput label="Board address" placeholder={`${location.origin}/b/…`} value={link} onChange={setLink}
                    error={linkError || undefined} help="Paste the address of a board you can edit. Review links aren’t saved." />
                  <Button type="submit" variant="secondary" disabled={!link.trim()}>Add</Button>
                </form>
                {view.recents.state === "unclaimed" && (
                  <div className="docs-import">
                    <p><strong>{view.recents.count}</strong> board{view.recents.count === 1 ? "" : "s"} opened in this browser before My documents.
                      Only boards your account can edit are added, nothing is changed, and boards you removed stay removed.
                      On a shared browser, add them only if they are yours.</p>
                    <Button variant="secondary" onClick={() => void library.importRecents()}>Add from this browser</Button>
                  </div>
                )}
                {view.recents.state === "other" && (
                  <div className="docs-import">
                    <p>This browser’s older Recents were saved by another account, so they aren’t offered here. Clearing them only forgets pointers; no drawings change.</p>
                    <Button variant="secondary" onClick={() => library.clearOldRecents()}>Clear old browser recents</Button>
                  </div>
                )}
              </details>
            )}
          </section>

          <section className="docs-group" aria-labelledby="docs-device">
            <header className="docs-group-head">
              <h3 id="docs-device"><HardDrive aria-hidden="true" /> On this device<span className="docs-count">{recovery.length + local.length}</span></h3>
            </header>
            <p className="docs-note">Stored in this browser only. Listing or opening them never uploads anything, and they work without signing in.</p>
            {deviceError && <p role="alert" className="doc-error">{deviceError}</p>}
            {!deviceError && !recovery.length && !local.length && <p className="docs-empty">No local drafts or recovery drafts.</p>}
            {(recovery.length > 0 || local.length > 0) && <ul className="docs-list" aria-label="On this device">{[...recovery, ...local].map(deviceRow)}</ul>}
            {removedLocal.length > 0 && (
              <details className="draft-removed">
                <summary>Hidden local drafts ({removedLocal.length})</summary>
                <p>These drawings are still saved in this profile. Reopen one to return it to the list.</p>
                <ul className="docs-list" aria-label="Hidden local drafts">{removedLocal.map(deviceRow)}</ul>
              </details>
            )}
          </section>
    </>
  );

  if (page) {
    return (
      <section className="local-drafts my-documents docs-page" aria-labelledby="docs-heading" ref={dialog as unknown as Ref<HTMLElement>}>
        {content}
      </section>
    );
  }
  return (
    <>
      <Button role={compact ? "menuitem" : undefined} variant="ghost" className="drafts-trigger" aria-label="My documents" title="My documents"
        aria-haspopup="dialog" onClick={() => void show()}>
        <FolderClock /> <span>My documents…</span>
      </Button>
      {createPortal(
        <dialog className="local-drafts my-documents" aria-labelledby="docs-heading" ref={dialog}
          onKeyDown={event => event.stopPropagation()} onCancel={event => { if (busy) event.preventDefault(); }}>
          {content}
        </dialog>,
        document.body,
      )}
    </>
  );
}
