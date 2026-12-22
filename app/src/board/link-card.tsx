import { invoke, isTauri } from "@tauri-apps/api/core";
import { ArrowUpRight, Link2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { loadPreview, provider } from "./link-preview";
import type { BoardNode } from "./model";
import "./link-card.css";

export function LinkCard({ node, onError }: { node: BoardNode; onError: (message: string) => void }) {
  const url = new URL(node.label);
  const path = url.pathname + (url.search ? "?…" : "") + (url.hash ? "#…" : "");
  const preview = node.preview;
  const start = useRef({ x: 0, y: 0 });
  return (
    <div className="link-card">
      {preview?.image && <img src={preview.image} alt="" draggable={false} onError={e => { e.currentTarget.hidden = true; }} />}
      <div className="link-source">
        <Link2 size={15} />
        <bdi>{url.host}</bdi>
        <Button variant="ghost" iconOnly icon={<ArrowUpRight />} aria-label={`Open ${url.host}`} title={`Open ${url.origin}${path}`}
          onPointerDown={event => {
            event.stopPropagation();
            start.current = { x: event.clientX, y: event.clientY };
          }}
          onClick={event => {
            if (event.detail && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 4) return;
            if (isTauri()) {
              void invoke("open_source", { url: url.href }).catch(() => onError("Could not open the link in your browser."));
            } else window.open(url.href, "_blank", "noopener,noreferrer");
          }} />
      </div>
      <strong data-path={!preview?.title || undefined}>{preview?.title || (path === "/" ? url.origin : path)}</strong>
      {preview?.description && <p>{preview.description}</p>}
    </div>
  );
}

export function LinkActions({ node, apply, remove }: {
  node: BoardNode;
  apply: (patch: Pick<BoardNode, "height" | "preview">) => void;
  remove: () => void;
}) {
  const api = provider(node.label);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  async function load() {
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    const preview = await loadPreview(node.label, controller.signal).catch(() => undefined);
    window.clearTimeout(timeout);
    if (request.current !== controller) return;
    request.current = null;
    if (!preview) return setStatus("failed");
    setStatus("idle");
    apply({ preview, height: 68 + (preview.image ? 120 : 0) + (preview.title ? 18 : 0) + (preview.description ? 36 : 0) });
  }

  return <>
    {node.preview ? (
      <Button variant="ghost" onClick={() => apply({ preview: undefined, height: 68 })}>Remove preview</Button>
    ) : api ? (
      <Button variant="ghost" disabled={status === "loading"} onClick={load}
        title={`Contact ${api.name} for public details${api.name === "Wikipedia" ? " and Wikimedia for an image" : ""}. Save them on this board.`}>
        {status === "loading" ? "Loading…" : status === "failed" ? "Unavailable · Retry" : `Load ${api.name} preview`}
      </Button>
    ) : <span>Link only</span>}
    <Button variant="ghost" iconOnly icon={<Trash2 />} aria-label="Delete" onClick={remove} />
  </>;
}
