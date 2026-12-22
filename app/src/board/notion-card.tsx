import { FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/instrument/button";
import { linkNotion, useNotionPage, type NotionScope } from "./notion-client";
import { notionModes, notionSource, type NotionMode } from "./notion";
import { NotionDocument, NotionOpen, NotionSourceForm, NotionStatusView } from "./notion-view";
import type { BoardNode } from "./model";

const modeLabel: Record<NotionMode, string> = {
  title: "Title only", subtitle: "Title + subtitle", excerpt: "Title + excerpt", full: "Full content",
};

export function NotionCard({ node, scope, wait, onError }: {
  node: BoardNode; scope?: NotionScope; wait?: boolean; onError: (message: string) => void;
}) {
  const mode = node.notion?.mode ?? "title";
  const { page, status, refresh } = useNotionPage(node.notion?.ref, mode, scope, wait);
  return <div className="link-card notion-card">
    <div className="link-source">
      <FileText size={15} /><bdi>Notion</bdi>
      {page && <NotionOpen url={notionSource(page.page)} text="Open in Notion" iconOnly onError={onError} />}
    </div>
    <strong onCopy={event => event.preventDefault()}>{page?.title || "Notion page"}</strong>
    {page ? mode === "full" ? (
      <div className="notion-card-scroll" data-notion-scroll tabIndex={0} aria-label="Notion page content"
        onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
        <NotionDocument {...page} onError={onError} />
      </div>
    ) : (mode === "subtitle" && page.subtitle || mode === "excerpt" && page.excerpt || page.limited) && (
      <div onCopy={event => event.preventDefault()}>
        {mode === "subtitle" && page.subtitle && <p>{page.subtitle}</p>}
        {mode === "excerpt" && page.excerpt && <p>{page.excerpt}</p>}
        {page.limited && <p>Partial view</p>}
      </div>
    ) : !node.notion?.ref ? <p>Set source to link a Notion page.</p>
      : wait ? <p role="status">Waiting for board sync…</p>
      : <NotionStatusView status={status} refresh={refresh} onError={onError} />}
  </div>;
}

export function NotionCardActions({ node, cloud, apply, remove, onError }: {
  node: BoardNode; cloud?: string; apply: (notion: NonNullable<BoardNode["notion"]>) => void;
  remove: () => void; onError: (message: string) => void;
}) {
  const [edit, setEdit] = useState(false);
  const mode = node.notion?.mode ?? "title";
  return edit ? <NotionSourceForm reportError={onError} cancel={() => setEdit(false)} submit={async (url, signal) => {
    const { ref } = await linkNotion(url, { pending: true, cloud, signal });
    if (signal.aborted) return;
    apply({ ref, mode });
    setEdit(false);
  }} /> : <>
    <label className="notion-mode"><span>Notion</span>
      <select aria-label="Notion card display mode" value={mode} onChange={event => apply({ ...node.notion, mode: event.target.value as NotionMode })}>
        {notionModes.map(mode => <option key={mode} value={mode}>{modeLabel[mode]}</option>)}
      </select>
    </label>
    <Button variant="ghost" onClick={() => setEdit(true)}>{node.notion?.ref ? "Change source" : "Set source"}</Button>
    <Button variant="ghost" iconOnly icon={<Trash2 />} aria-label="Delete" onClick={remove} />
  </>;
}
