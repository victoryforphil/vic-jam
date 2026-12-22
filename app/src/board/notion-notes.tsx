import { RefreshCw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { useNotionPage, type NotionScope } from "./notion-client";
import { hasPrivateNotes, privateNotes } from "./notion-drafts";
import { notionLeaseMs, notionSource } from "./notion";
import { NotionDocument, NotionOpen, NotionStatusView } from "./notion-view";

export function NotionSectionContent({ reference, scope, wait, onUnlink, onError }: {
  reference: string; scope?: NotionScope; wait?: boolean; onUnlink?: () => void; onError: (message: string) => void;
}) {
  const { page, status, refresh } = useNotionPage(reference, "full", scope, wait);
  return <>
    <div className="notion-notes-bar">
      <span>Linked Notion page</span>
      <Button variant="ghost" icon={<RefreshCw size={14} />} onClick={refresh} disabled={wait}>Refresh</Button>
      {page && <NotionOpen url={notionSource(page.page)} text="Edit in Notion" onError={onError} />}
      {onUnlink && <Button variant="ghost" onClick={onUnlink}>Unlink</Button>}
    </div>
    <div className="notion-notes-body" onCopy={event => event.preventDefault()} onDragStart={event => event.preventDefault()}>
      {page ? <><h3>{page.title || "Notion page"}</h3><NotionDocument {...page} onError={onError} /></>
        : wait ? <p role="status">Waiting for the linked reference to sync…</p>
        : <NotionStatusView status={status} refresh={refresh} onError={onError} />}
    </div>
  </>;
}

type Draft = { scope: string; source: string; store: Awaited<ReturnType<typeof privateNotes>> };

export function usePrivateNotes(board: string, section: string, enabled: boolean) {
  const scope = JSON.stringify([board, section]);
  const [draft, setDraft] = useState<Draft>();
  const [failed, setFailed] = useState(false);
  const [check, setCheck] = useState(0);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const current = enabled && draft?.scope === scope ? draft : undefined;
  useLayoutEffect(() => {
    if (!enabled || !hasPrivateNotes(board, section)) return;
    let pending: AbortController | undefined, timer: number | undefined;
    function clear() {
      pending?.abort();
      window.clearTimeout(timer);
      setDraft(undefined);
      setFailed(false);
    }
    async function load() {
      clear();
      if (document.hidden) return;
      const request = new AbortController();
      pending = request;
      try {
        await writes.current.catch(() => {});
        if (request.signal.aborted) return;
        const store = await privateNotes(board, section, request.signal);
        const source = await store.read();
        if (request.signal.aborted) return;
        if (source !== undefined) setDraft({ scope, store, source });
        timer = window.setTimeout(() => void load(), notionLeaseMs);
      } catch { if (!request.signal.aborted) setFailed(true); }
    }
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      pending?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [board, section, enabled, scope, check]);

  return {
    source: current?.source,
    failed: enabled && failed,
    retry: () => setCheck(value => value + 1),
    write(source: string) {
      if (!current) return;
      setDraft({ ...current, source });
      const saved = writes.current.catch(() => {}).then(() => current.store.write(source));
      writes.current = saved;
      return saved;
    },
  };
}
