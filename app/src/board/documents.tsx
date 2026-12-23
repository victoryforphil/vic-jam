import {
  AlertTriangle, CircleCheck, Cloud, CloudOff, ExternalLink, EyeOff, FolderClock, HardDrive, KeyRound, LayoutGrid, List, ListX, Pencil, Plus, RefreshCw, Trash2, X,
} from "lucide-react";
import {
  useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type FormEvent, type KeyboardEvent, type ReactNode, type Ref,
} from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { EmptyState } from "../components/instrument/empty-state";
import { Select, TextInput } from "../components/instrument/fields";
import { Notice } from "../components/instrument/notice";
import { ActionMenu, type MenuAction } from "./action-menu";
import { cloudAccess } from "./cloud-access";
import { DeleteDrawing, type Deletion } from "./delete-drawing";
import { DesktopSignIn, DesktopSignOut, HeldForOthers, siteName, useDesktopSession } from "./desktop-account";
import { DocumentPreview } from "./document-preview";
import type { Hosted } from "./hosted-documents";
import { documentsView, type DocumentsView } from "./documents-view";
import { deleteLocalDraft, finishImageCleanup } from "./image-use";
import { libraryController, type Row } from "./library-controller";
import { RegistrationNotice } from "./registration-notice";
import { libraryLimits, type LibrarySort } from "./library-model";
import { fullTime, whenText } from "./library-time";
import { boardChoiceKey, type BoardChoice, type DraftControls, type RecentBoard } from "./local-drafts";
import type { Board } from "./model";
import { thumbnailCache, thumbnailKey } from "./thumbnail-cache";
import "./local-drafts.css";
// Documents wears the Settings shell: its rail, header and controls.
import "./settings.css";
import "./documents.css";

type Props = {
  current: { id: string; cloud: boolean; key?: string };
  /** Browser recents, local drafts and unsynced recovery drafts for this profile. */
  list: () => Promise<BoardChoice[]>;
  open: (choice: BoardChoice) => Promise<void>;
  setRemoved: (choice: RecentBoard, removed: boolean) => void;
  onNew: (place: Place) => void;
  /** Desktop only: opens the web library in the system browser. */
  hosted?: Hosted;
  controls?: Ref<DraftControls>;
  compact: boolean;
  /** Only on the /documents route: the same library as a page, loaded on arrival, with no board behind it. */
  brand?: ReactNode;
  /** The open editor, when there is one. Deleting its drawing leaves it on screen, read-only. */
  editor?: { board: () => Board; imagesInUse: () => Iterable<string>; markDeleted: () => void };
};

const sortLabels: { value: LibrarySort; label: string }[] = [
  { value: "opened", label: "Last opened" },
  { value: "edited", label: "Last edited" },
  { value: "title", label: "Title A–Z" },
];

const places = [
  { id: "cloud", label: "Cloud documents", icon: Cloud, note: "Saved to your account, on all your devices." },
  { id: "device", label: "On this device", icon: HardDrive, note: isTauri() ? "Stored on this computer only. Works without signing in." : "Stored in this browser only. Works without signing in." },
] as const;
type Place = typeof places[number]["id"];

const layouts: { value: DocumentsView; label: ReactNode }[] = [
  { value: "gallery", label: <span title="Gallery"><LayoutGrid aria-hidden="true" /><span className="iu-sr">Gallery</span></span> },
  { value: "list", label: <span title="List"><List aria-hidden="true" /><span className="iu-sr">List</span></span> },
];

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function MyDocuments({ current, list, open, setRemoved, onNew, controls, compact, brand, editor, hosted }: Props) {
  const page = brand !== undefined;
  const dialog = useRef<HTMLDialogElement>(null);
  const pageRoot = useRef<HTMLElement>(null);
  const closeDialog = () => dialog.current?.close();
  const heading = useRef<HTMLHeadingElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const [device, setDevice] = useState<BoardChoice[]>([]);
  const [deviceError, setDeviceError] = useState("");
  const tabs = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place>("cloud");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string }>();
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [layout, setLayout] = useState<DocumentsView>(() => documentsView.read());
  const [deleting, setDeleting] = useState<Deletion & { trigger: HTMLElement | null }>();
  const [deviceNotice, setDeviceNotice] = useState("");
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [previews] = useState(() => thumbnailCache());
  const gallery = layout === "gallery";

  // A browser is signed in by the site itself. The desktop is signed in only while it is paired.
  const desktop = isTauri();
  const session = useDesktopSession();
  const connected = !desktop || session.phase === "connected";
  const [shown, setShown] = useState(page);

  // One controller per account, so nothing listed for one person can show for another.
  const access = useMemo(cloudAccess, [session.account, session.origin]); // eslint-disable-line react-hooks/exhaustive-deps
  const library = useMemo(() => {
    const { store } = access;
    return libraryController({
      service: access.library, storage: access.storage, origin: access.origin, session: access.proof,
      // Recents from before accounts exist only in browsers.
      browserRecents: () => { try { return desktop ? [] : store.recents(); } catch { return []; } },
      clearBrowserRecents: () => store.clearRecents(),
      // Deleting for everyone stays on the site. The desktop connection doesn't allow it.
      deleteCloud: desktop ? undefined : id => access.boards.edit.delete(id),
      onDeleted: id => store.markDeleted(id),
    });
  }, [access, desktop]);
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
    if (dialog.current?.open) return;
    setError("");
    setEditing(undefined);
    setQuery("");
    setDeviceNotice("");
    setPlace("cloud");
    setNow(Date.now());
    library.dismiss();
    dialog.current?.showModal();
    setShown(true);
    heading.current?.focus();
    const loaded = connected ? library.load({ query: "" }) : undefined;
    await loadDevice();
    void finishImageCleanup(editor?.imagesInUse).catch(() => {});
    await loaded;
    if (remove?.kind === "cloud") void removeRow(remove.id, remove.title);
  }
  useImperativeHandle(controls, () => ({ show: remove => void show(remove) }));

  useEffect(() => () => clearTimeout(timer.current), []);
  // Previews live in memory only, for one library, while Documents is showing.
  const scope = view.phase === "signin" ? undefined : view.libraryId;
  useEffect(() => () => { if (scope) previews.forget(scope); }, [previews, scope]);
  useEffect(() => () => previews.clear(), [previews]);
  useEffect(() => { if (page) void show(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Signing in while this is open loads the library. Losing the session clears it: a load without one shows no rows.
  const linked = useRef(connected);
  useEffect(() => {
    if (!desktop || linked.current === connected) return;
    linked.current = connected;
    if (!shown) return;
    if (!connected) setEditing(undefined);
    void library.load({ query: "" });
    void loadDevice();
  }, [desktop, connected, shown, library]); // eslint-disable-line react-hooks/exhaustive-deps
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

  // The focused control can leave the page. Move to a related one, unless the person already went elsewhere.
  function refocus(from: Element | null, ...selectors: string[]) {
    requestAnimationFrame(() => {
      const root = pageRoot.current ?? dialog.current, now = document.activeElement;
      if (now !== from && now !== document.body && now !== root) return;
      selectors.map(selector => root?.querySelector<HTMLElement>(selector)).find(Boolean)?.focus();
    });
  }
  // A card's Open button, or its menu when that drawing can't be opened.
  const card = (row: string) => [`${row} .doc-open:enabled`, `${row} .action-menu-trigger`];

  function cancelRename(id: string) {
    refocus(document.activeElement, `[data-doc="${id}"] .action-menu-trigger`);
    setEditing(undefined);
  }

  async function undoRemoval(id: string) {
    const from = document.activeElement;
    await library.undo();
    // A failed Undo keeps its button. A restored card can be beyond the first page, so search is the fallback.
    if (!library.state().notice?.undo) refocus(from, ...card(`[data-doc="${id}"]`), ".docs-tools input");
  }

  async function showMore() {
    const from = document.activeElement, count = library.state().rows.length;
    await library.more();
    const next = library.state().rows[count];
    refocus(from, ...(next ? card(`[data-doc="${next.id}"]`) : []), ".docs-more", ".docs-tools input");
  }

  async function hideDraft(row: Extract<BoardChoice, { kind: "local" }>) {
    const from = document.activeElement, shown = [...recovery, ...local];
    const at = shown.indexOf(row), next = shown[at + 1] ?? shown[at - 1];
    setRemoved(row, true);
    await loadDevice();
    refocus(from, ...(next ? card(`[data-row="${CSS.escape(boardChoiceKey(next))}"]`) : []), ".docs-more-section summary");
  }

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const id = editing.id;
    if (await library.rename(id, editing.value)) {
      setEditing(undefined);
      requestAnimationFrame(() => (pageRoot.current ?? dialog.current)?.querySelector<HTMLElement>(`[data-doc="${id}"] .doc-open`)?.focus());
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

  function changeLayout(next: DocumentsView) {
    setLayout(next);
    documentsView.write(next);
  }

  // Two categories, so every arrow goes to the other one. The rail is a row in a narrow window.
  function navigate(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = 1;
    else if (/^Arrow(Up|Down|Left|Right)$/.test(event.key)) next = place === "cloud" ? 1 : 0;
    else return;
    event.preventDefault();
    setPlace(places[next].id);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[next].focus();
  }

  async function refresh() {
    setNow(Date.now());
    library.dismiss();
    previews.retryFailed();
    setPreviewAttempt(value => value + 1);
    setRefreshing(true);
    await library.load();
    setRefreshing(false);
  }

  // One explicitly chosen drawing. A cloud row stays listed until the Worker confirms.
  async function confirmDeletion({ document, title, cloud }: Deletion): Promise<{ ok: true } | { ok: false; message: string }> {
    if (document.kind === "cloud") {
      const result = await library.deleteDrawing(document.id);
      if (!result.ok) return result;
      if (view.libraryId) previews.forget(view.libraryId, document.id);
      if (current.cloud && current.id === document.id) editor?.markDeleted();
    } else {
      try {
        if (document.kind === "local") await deleteLocalDraft(document.id, editor?.imagesInUse);
        else await access.claims.discard(access.store, document.key, document.revision);
      } catch (reason) {
        return { ok: false, message: document.kind === "recovery" && reason instanceof Error ? reason.message
          : "Couldn’t finish deleting this drawing from this browser. Try again." };
      }
      previews.forget("device", document.kind === "local" ? document.id : document.key);
      if (document.kind === "local" && !current.cloud && current.id === document.id) editor?.markDeleted();
      setDeviceNotice(document.kind === "local" ? `“${title || "Untitled"}” was deleted from this device. It can’t be restored.`
        : cloud === "deleted" ? `The recovery copy of “${title || "Untitled"}” was deleted.` : `The unsynced edits to “${title || "Untitled"}” were discarded.`);
    }
    await loadDevice();
    return { ok: true };
  }

  function closeDeletion(deleted: boolean) {
    const trigger = deleting?.trigger;
    setDeleting(undefined);
    requestAnimationFrame(() => (deleted || !trigger?.isConnected ? heading.current : trigger)?.focus());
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
    const blocked = busy || !!row.busy;
    const offline = !live || !!view.fromCache;
    const actions: MenuAction[] = [];
    if (!row.unavailable && !row.deleted && !isCurrent && !pending) {
      actions.push({ label: "Rename", icon: <Pencil />, disabled: blocked || offline, reason: offline ? "Reconnect to rename." : undefined,
        run: () => { library.dismiss(); setEditing({ id: row.id, value: row.title }); } });
    }
    actions.push({ label: "Remove from my documents", icon: <ListX />, disabled: blocked || view.fromCache, reason: view.fromCache ? "Reconnect to remove." : undefined,
      run: () => void removeRow(row.id, row.title) });
    if (!row.deleted) {
      const reason = desktop ? "Delete it in your browser. The desktop app can’t delete cloud drawings."
        : offline ? "Reconnect to delete."
        : row.unavailable ? "Not found, or your account can’t open it."
        : row.canDelete === false ? "Only the person who created it can delete it."
        : row.canDelete === undefined ? "Couldn’t confirm who created it. Refresh to check." : undefined;
      actions.push({ label: "Delete drawing…", icon: <Trash2 />, danger: true, disabled: blocked || !!reason, reason,
        run: trigger => { library.dismiss(); setDeleting({ document: { kind: "cloud", id: row.id }, title: row.title, unsynced: pending, trigger,
          onScreen: isCurrent ? editor?.board : undefined }); } });
    }
    const preview = gallery && scope && (row.deleted || row.unavailable
      ? <span className="doc-preview" data-state="none" aria-hidden="true"><span>No preview</span></span>
      : <DocumentPreview cache={previews} cacheKey={thumbnailKey(scope, row.id, row.revision)} attempt={previewAttempt}
          document={{ kind: "cloud", id: row.id }} />);
    const flag = row.deleted ? <span className="doc-flag" data-tone="warning"><Trash2 aria-hidden="true" />Deleted by its creator</span>
      : row.unavailable ? <span className="doc-flag" data-tone="warning"><AlertTriangle aria-hidden="true" />Not found, or no editing access</span>
      : pending ? <span className="doc-flag"><CloudOff aria-hidden="true" />Unsynced on this device</span> : undefined;
    const opened = <span title={fullTime(row.openedAt)}>Opened {whenText(row.openedAt, now)}</span>;
    const edited = <span title={fullTime(row.editedAt)}>Edited {whenText(row.editedAt, now)}</span>;
    return (
      <li key={row.id} data-doc={row.id} data-unavailable={row.unavailable || row.deleted || undefined} aria-busy={!!row.busy}>
        {renaming ? (
          <>
            {preview}
            <form className="doc-rename" onSubmit={submitRename}>
              <TextInput label={`New title for ${name}`} hideLabel autoFocus value={editing!.value} maxLength={libraryLimits.title}
                onChange={value => setEditing({ id: row.id, value })}
                onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); cancelRename(row.id); } }} />
              <Button variant="primary" type="submit" loading={row.busy === "rename" ? true : undefined}>Save</Button>
              <Button variant="ghost" onClick={() => { library.dismiss(); cancelRename(row.id); }}>Cancel</Button>
            </form>
          </>
        ) : (
          <>
            <Button variant="ghost" className="doc-open" aria-current={isCurrent ? "true" : undefined}
              disabled={isCurrent || row.deleted || busy || !!row.busy}
              aria-label={`Open ${name}${row.deleted ? " (deleted)" : row.unavailable ? " (unavailable)" : ""}`}
              aria-describedby={`doc-about-${row.id}`}
              onClick={() => void choose({ kind: "cloud", id: row.id, title: row.title })}>
              {preview}
              <span className="doc-title" title={name}>{name}</span>
              {isCurrent && <span className="doc-badge">Current</span>}
              {/* A card says one thing: what needs attention, or else the time that the list is sorted by. */}
              <span className="doc-about" id={`doc-about-${row.id}`}>
                {flag}
                {gallery ? !flag && (view.sort === "opened" ? opened : edited) : <span className="doc-times">{opened}{edited}</span>}
              </span>
            </Button>
            <div className="doc-actions">
              <ActionMenu label={`Actions for ${name}`} actions={actions} />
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
    const detail = row.kind === "recovery" ? row.deleted ? "Recovery copy · its cloud drawing was deleted" : "Unsynced recovery draft · edits not yet in the cloud"
      : row.kind === "local" ? `Local draft ${row.number} · ${corrupt ? "Cannot open" : "Revision " + row.revision}` : "";
    const name = row.title || "Untitled";
    const actions: MenuAction[] = [];
    if (row.kind === "local") {
      if (!removed) actions.push({ label: "Hide from this list", icon: <EyeOff />, disabled: busy,
        run: () => void hideDraft(row) });
      actions.push({ label: "Delete drawing…", icon: <Trash2 />, danger: true, disabled: busy || corrupt,
        reason: corrupt ? "This version can’t read it, so it is kept. A newer version may open it." : undefined,
        run: trigger => setDeleting({ document: { kind: "local", id: row.id }, title: row.title, trigger, onScreen: active ? editor?.board : undefined }) });
    } else if (row.kind === "recovery") {
      actions.push({ label: row.deleted ? "Delete recovery copy…" : "Discard unsynced edits…", icon: <Trash2 />, danger: true, disabled: busy || active || row.open,
        reason: active ? "It is open now. Open another drawing first." : row.open ? "It is open in another tab. Close it there first." : undefined,
        run: trigger => setDeleting({ document: { kind: "recovery", id: row.id, key: row.key, revision: row.revision }, title: row.title, trigger,
          cloud: row.deleted ? "deleted" : row.created === false ? "never" : "kept" }) });
    }
    return (
      <li key={boardChoiceKey(row)} data-row={boardChoiceKey(row)}>
        <Button variant="ghost" className="doc-open" aria-current={active ? "true" : undefined} disabled={(active && !removed) || corrupt || busy}
          aria-label={removed && !corrupt ? `Reopen ${name} and return it to Recents` : undefined}
          onClick={() => void choose(row)}>
          {gallery && row.kind !== "cloud" && <DocumentPreview cache={previews} attempt={previewAttempt}
            cacheKey={thumbnailKey("device", row.kind === "recovery" ? row.key : row.id, row.revision ?? null)}
            document={row.kind === "recovery" ? { kind: "recovery", id: row.id, key: row.key } : { kind: "local", id: row.id }} />}
          <span className="doc-title" title={name}>{name}</span>
          {active && <span className="doc-badge">Current</span>}
          <span className="doc-about">{row.kind === "recovery"
            ? <span className="doc-flag"><CloudOff aria-hidden="true" />{row.deleted ? "Recovery copy of a deleted drawing" : "Unsynced recovery draft"}</span>
            : <span>{row.kind === "local" && gallery && !corrupt ? `Local draft ${row.number}` : detail}</span>}</span>
        </Button>
        {actions.length > 0 && <div className="doc-actions"><ActionMenu label={`Actions for ${name} (${detail})`} actions={actions} /></div>}
      </li>
    );
  }

  const newDocument = () => { onNew(place); closeDialog(); };
  const retry = <Button variant="secondary" loading={refreshing ? true : undefined} onClick={() => void refresh()}>Retry</Button>;

  const signIn = (
    <section className="docs-sign-in" aria-label="Sign in">
      <h4>{session.account ? "Disconnected" : "Your cloud drawings, in this app"}</h4>
      {shown && <DesktopSignIn
        intro={`Sign in to ${siteName()} through your browser to see your cloud documents here, open them and keep editing. Changes save as you draw.`}
        ended="The connection to your browser ended. Unsynced edits are kept on this computer. Sign in again to see your cloud documents." />}
      <p>This is optional. Local drafts stay on this computer, and signing in never uploads them.</p>
      {hosted && <Button variant="ghost" icon={<ExternalLink />} onClick={hosted.open}>Open My documents on the web</Button>}
    </section>
  );

  const cloudPane = !connected ? signIn : (
    <>
      {view.phase === "signin" && (
        <Notice tone="caution" title="Sign in again to see My documents" icon={<KeyRound />}
          actions={page ? <Button variant="secondary" onClick={() => location.reload()}>Sign in again</Button>
            : <><Button variant="secondary" onClick={() => window.open("/", "_blank", "noopener")}>Sign in again</Button>{retry}</>}>
          {page
            ? "Your session ended. Sign in again to load this page. Drafts on this device are not affected."
            : "Your session ended. Sign in in the new tab, then choose Retry. Edits and drafts in this tab stay on this device."}
        </Notice>
      )}
      {(view.phase === "offline" || view.phase === "error") && (
        <Notice tone="caution" title={view.fromCache ? "Offline or unreachable" : "My documents is unreachable"} icon={<CloudOff />} actions={retry}>
          {view.message}{view.fromCache && view.syncedAt && ` Last synced ${clock(view.syncedAt)}.`} Drafts under On this device still work.
        </Notice>
      )}

      {view.phase !== "signin" && (
        <div className="docs-tools">
          <TextInput label="Search documents" hideLabel type="search" placeholder="Search titles" value={query} maxLength={libraryLimits.query}
            onChange={search} disabled={!live && !loading} />
          <Select label="Sort by" hideLabel size="md" value={view.sort} disabled={!live}
            options={sortLabels} onChange={value => void library.load({ sort: value as LibrarySort })} />
          <Button variant="ghost" iconOnly icon={<RefreshCw />} loading={loading || refreshing ? true : undefined} aria-label="Reload My documents"
            title={live && view.syncedAt ? `Refresh. Synced ${clock(view.syncedAt)}` : "Refresh"} onClick={() => void refresh()} />
        </div>
      )}

      <div className="docs-announce" role="status">
        {view.notice && <>
          <span>{view.notice.text}</span>
          {view.notice.undo && <Button variant="secondary" ref={undoButton} aria-label={`Undo removal: ${view.notice.undo.title}`}
            onClick={() => void undoRemoval(view.notice!.undo!.id)}>Undo</Button>}
        </>}
      </div>

      <p className="docs-matches" role="status">
        {live && searching && view.rows.length > 0 && `${view.total} ${view.total === 1 ? "match" : "matches"} for “${view.query.trim()}”`}
      </p>

      {loading && <EmptyState state="loading" title="Loading your documents" detail="Looking up your cloud documents." />}
      {view.phase === "ready" && !view.rows.length && !searching && (
        <EmptyState title="No cloud documents yet" icon={<Cloud />}
          detail="Documents you create or open while signed in appear here on every device. Add one below by its link, or start a new one."
          action={<Button variant="primary" icon={<Plus />} onClick={newDocument}>New document</Button>} />
      )}
      {live && !view.rows.length && searching && (
        <EmptyState title="No documents match" detail={<>Nothing in your cloud documents matches “{view.query}”.</>}
          action={<Button variant="secondary" onClick={() => {
            refocus(document.activeElement, ".docs-tools input");
            setQuery("");
            void library.load({ query: "" });
          }}>Clear search</Button>} />
      )}
      {view.rows.length > 0 && <ul className="docs-list" data-view={layout} aria-label="Cloud documents" aria-busy={view.loadingMore}>{view.rows.map(cloudRow)}</ul>}
      {view.hasMore && <Button variant="secondary" className="docs-more" loading={view.loadingMore ? true : undefined}
        onClick={() => void showMore()}>Show more ({view.total - view.rows.length})</Button>}
      {showBrowserCloud && (
        <>
          <h4>Opened in this browser</h4>
          <ul className="docs-list" data-view="list" aria-label="Cloud boards opened in this browser">{browserCloud.map(row => (
            <li key={row.id}><Button variant="ghost" className="doc-open" disabled={busy} onClick={() => void choose(row)}>
              <span className="doc-title">{row.title || "Untitled"}</span>
              <span className="doc-about">Cloud board · saved in this browser only</span></Button></li>
          ))}</ul>
        </>
      )}

      {view.phase === "ready" && (
        <details className="docs-more-section">
          <summary>Add documents</summary>
          <form onSubmit={submitLink} className="docs-link">
            <TextInput label="Board address" placeholder={`${access.origin}/b/…`} value={link} onChange={setLink}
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
    </>
  );

  const devicePane = (
    <>
      <div className="docs-announce" role="status">{deviceNotice && <span>{deviceNotice}</span>}</div>
      {deviceError && <p role="alert" className="doc-error">{deviceError}</p>}
      {!deviceError && !recovery.length && !local.length && (
        <EmptyState title={desktop ? "Nothing on this computer" : "Nothing on this device"} icon={<HardDrive />} detail="Local drafts and unsynced recovery drafts appear here." />
      )}
      {(recovery.length > 0 || local.length > 0) && <ul className="docs-list" data-view={layout} aria-label="On this device">{[...recovery, ...local].map(deviceRow)}</ul>}
      {removedLocal.length > 0 && (
        <details className="docs-more-section">
          <summary>Hidden local drafts ({removedLocal.length})</summary>
          <p>These drawings are still saved in this profile. Reopen one to return it to the list.</p>
          <ul className="docs-list" data-view={layout} aria-label="Hidden local drafts">{removedLocal.map(deviceRow)}</ul>
        </details>
      )}
      {desktop && shown && <HeldForOthers />}
    </>
  );

  const Title = page ? "h1" : "h2";
  const here = places.find(item => item.id === place)!;
  // A search changes the total, so the rail shows a count only for the whole library.
  const counts: Record<Place, number | undefined> = { cloud: live && !searching ? view.total : undefined, device: recovery.length + local.length };
  const content = (
    <>
      <div className="docs-title">
        {brand}
        <Title id="docs-heading" ref={heading} tabIndex={-1}>My documents</Title>
      </div>
      <div ref={tabs} className="settings-tabs" role="tablist" aria-orientation="vertical" aria-labelledby="docs-heading" onKeyDown={navigate}>
        {places.map(({ id, label, icon: Icon }) => (
          <Button key={id} variant="ghost" role="tab" id={`docs-tab-${id}`} icon={<Icon />} aria-selected={place === id} aria-controls="docs-pane"
            tabIndex={place === id ? 0 : -1} onClick={() => setPlace(id)}>
            <span>{label}</span>
            {id === "device" && recovery.length > 0 && <span className="docs-unsynced" title="Includes unsynced changes">
              <CloudOff aria-hidden="true" /><span className="iu-sr">, includes unsynced changes,</span></span>}
            {counts[id] !== undefined && <span className="docs-count">{counts[id]}</span>}
          </Button>
        ))}
      </div>
      <div className="docs-place">
        <p>{here.note}</p>
        {desktop && connected && <div className="docs-connection">
          <p className="desktop-connected" role="status"><CircleCheck aria-hidden="true" /> {siteName(session.origin)}</p>
          {shown && <DesktopSignOut />}
        </div>}
      </div>
      <header>
        <h3>{here.label}</h3>
        <SegmentedControl label="View" choices={layouts} value={layout} onChange={changeLayout} />
        <Button variant="primary" className="docs-new" icon={<Plus />} aria-label="New document" disabled={busy || (place === "cloud" && !connected)} title={place === "cloud" && !connected ? "Sign in to start a cloud document" : undefined}
          onClick={newDocument}>New document</Button>
        {!page && <Button variant="ghost" iconOnly icon={<X />} aria-label="Close My documents" disabled={busy} onClick={closeDialog} />}
      </header>
      <div key={place} className="settings-pane" role="tabpanel" id="docs-pane" aria-labelledby={`docs-tab-${place}`}>
        {error && <p role="alert" className="doc-error">{error}</p>}
        <RegistrationNotice onRetried={() => void library.load()} />
        {place === "cloud" ? cloudPane : devicePane}
      </div>
    </>
  );

  // Outside the list, so it stays put while rows change. It opens above the Documents dialog as well.
  const deletion = deleting && createPortal(
    <DeleteDrawing target={deleting} confirm={() => confirmDeletion(deleting)} close={closeDeletion} />, document.body);

  if (page) {
    return (
      <>
        <section className="board-settings my-documents docs-page" aria-labelledby="docs-heading" ref={pageRoot}>
          {content}
        </section>
        {deletion}
      </>
    );
  }
  return (
    <>
      <Button role={compact ? "menuitem" : undefined} variant="ghost" className="drafts-trigger" aria-label="My documents" title="My documents"
        aria-haspopup="dialog" onClick={() => void show()}>
        {desktop ? <Cloud /> : <FolderClock />} <span>My documents…</span>
      </Button>
      {createPortal(
        <dialog className="board-settings my-documents" aria-labelledby="docs-heading" ref={dialog} onClose={() => { previews.clear(); setShown(false); }}
          onKeyDown={event => event.stopPropagation()} onCancel={event => { if (busy) event.preventDefault(); }}>
          {content}
        </dialog>,
        document.body,
      )}
      {deletion}
    </>
  );
}
