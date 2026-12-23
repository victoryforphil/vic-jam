import { ImageOff, SquareDashed } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readDocument, readDocumentImage, type DocumentRef } from "./document-source";
import { renderThumbnail } from "./thumbnail";
import type { ThumbnailCache } from "./thumbnail-cache";
import "./document-preview.css";

// The renderer is imported with the app. As a lazy chunk, a deploy removed the file that open tabs still asked for,
// and every card said "Preview unavailable" until the page was reloaded.

// One small picture of the drawing itself. It sits inside the card's open button, whose name already says what the
// card is, so the picture and its states are decoration for assistive technology. Whatever happens here, the
// card's own actions keep working.
export function DocumentPreview({ cache, cacheKey, document, attempt }: {
  cache: ThumbnailCache;
  cacheKey: string;
  document: DocumentRef;
  /** Changes when the user asks for a refresh, so failed previews are tried again. */
  attempt: number;
}) {
  const frame = useRef<HTMLSpanElement>(null);
  const source = useRef(document);
  source.current = document;
  const [visible, setVisible] = useState(false);
  const thumbnail = useSyncExternalStore(cache.subscribe, () => cache.get(cacheKey));

  useEffect(() => {
    const observer = new IntersectionObserver(entries => setVisible(entries.at(-1)!.isIntersecting));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  // Only cards on screen cost anything. Scrolling one away withdraws its request.
  useEffect(() => visible ? cache.request(cacheKey, async signal => {
    const board = await readDocument(source.current, signal);
    return renderThumbnail(board, asset => readDocumentImage(source.current, asset, signal));
  }) : undefined, [cache, cacheKey, visible, attempt]);

  const state = thumbnail?.state ?? "loading";
  return (
    <span ref={frame} className="doc-preview" data-state={state} aria-hidden="true">
      {thumbnail?.state === "ready" ? <img src={thumbnail.url} alt="" draggable={false} />
        : state === "empty" ? <span><SquareDashed />Blank drawing</span>
        : state === "failed" ? <span><ImageOff />Preview unavailable</span>
        : <span>Loading preview…</span>}
    </span>
  );
}
