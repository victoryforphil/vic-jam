import { ArrowUpRight, FileText, RefreshCw } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../components/instrument/button";
import { NotionFailure, openNotionSource } from "./notion-client";
import { notionPageId, notionSource, type NotionBlock, type NotionRun, type NotionStatus } from "./notion";
import "./notion.css";

const statusText: Record<NotionStatus, string> = {
  "unconfigured": "Notion isn’t configured on this Vic Jam host.",
  "sign-in": "Vic Jam sign-in is required. On desktop, connect through Share first.",
  "connect": "Connect your Notion account to view this page.",
  "denied": "Page unavailable to this Notion account or workspace.",
  "unavailable": "Notion couldn’t be reached. Check your connection and retry.",
};

export function NotionStatusView({ status, refresh, onError }: { status?: NotionStatus; refresh: () => void; onError: (message: string) => void }) {
  return <div className="notion-status">
    <p role="status">{status ? statusText[status] : "Checking Notion access…"}</p>
    {status && <div className="notion-actions">
      {status !== "unconfigured" && <NotionOpen text={status === "connect" ? "Connect Notion" : "Notion connection"} onError={onError} />}
      <Button variant="ghost" icon={<RefreshCw size={14} />} onClick={refresh}>Retry</Button>
    </div>}
  </div>;
}

export function NotionOpen({ url, text, onError, iconOnly }: {
  url?: string; text: string; onError: (message: string) => void; iconOnly?: boolean;
}) {
  return <Button variant="ghost" icon={<ArrowUpRight size={15} />} aria-label={text} title={text}
    {...(iconOnly ? { iconOnly: true } as const : { children: text })}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => {
      event.stopPropagation();
      void openNotionSource(url).catch(() => onError("Couldn’t open Notion in your browser."));
    }} />;
}

export function NotionSourceForm({ submit, cancel, reportError }: {
  submit: (url: string, signal: AbortSignal) => Promise<void>; cancel: () => void; reportError: (message: string) => void;
}) {
  const [status, setStatus] = useState<NotionStatus>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const url = (new FormData(event.currentTarget).get("url") as string).trim();
    const id = notionPageId(url);
    if (!id) { setError("Enter an HTTPS Notion page URL."); return; }
    setBusy(true);
    setError("");
    setStatus(undefined);
    const controller = new AbortController();
    request.current = controller;
    try { await submit(notionSource(id), controller.signal); }
    catch (error) {
      if (error instanceof NotionFailure) setStatus(error.status);
      else setError(error instanceof Error ? error.message : "Couldn’t link this page.");
    } finally { setBusy(false); }
  }
  return <form className="notion-source-form" onSubmit={event => void link(event)}>
    <label>Notion page URL<input name="url" type="url" placeholder="https://www.notion.so/…" required maxLength={2048}
      spellCheck={false} autoComplete="off" disabled={busy} /></label>
    <div className="notion-actions">
      <Button type="submit" variant="primary" disabled={busy}>{busy ? "Linking…" : "Link page"}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
      {status && ["connect", "denied", "sign-in"].includes(status) && <NotionOpen text="Notion connection" onError={reportError} />}
    </div>
    {(error || status) && <p role="alert">{error || statusText[status!]}</p>}
  </form>;
}

function RichText({ runs, onError }: { runs: NotionRun[]; onError: (message: string) => void }) {
  return runs.map(({ text, marks, href }, index) => {
    let content: React.ReactNode = text;
    if (marks?.includes("code")) content = <code>{content}</code>;
    if (marks?.includes("bold")) content = <strong>{content}</strong>;
    if (marks?.includes("italic")) content = <em>{content}</em>;
    if (marks?.includes("strikethrough")) content = <s>{content}</s>;
    if (marks?.includes("underline")) content = <u>{content}</u>;
    return href ? <a key={index} href={href} rel="noopener noreferrer" target="_blank" onClick={event => {
      event.preventDefault();
      void openNotionSource(href).catch(() => onError("Couldn’t open Notion in your browser."));
    }}>{content}</a> : <Fragment key={index}>{content}</Fragment>;
  });
}

type RenderContext = { page: string; onError: (message: string) => void };

function Blocks({ blocks, context }: { blocks: NotionBlock[]; context: RenderContext }) {
  const { page, onError } = context;
  const rich = (runs: NotionRun[]) => <RichText runs={runs} onError={onError} />;
  const nested = (block: NotionBlock) => block.children?.length ? <Blocks blocks={block.children} context={context} /> : null;
  const output = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index], { id, type } = block;
    const text = rich(block.text);
    if (block.reference) {
      output.push(<div className="notion-reference" key={id}><FileText size={14} />
        <NotionOpen url={notionSource(page, id)} text={`${type.replaceAll("_", " ")} · View in Notion`} onError={onError} /></div>);
      continue;
    }
    switch (type) {
      case "bulleted_list_item":
      case "numbered_list_item": {
        const List = type === "numbered_list_item" ? "ol" : "ul";
        const items = [block];
        while (blocks[index + 1]?.type === type && !blocks[index + 1].reference) items.push(blocks[++index]);
        output.push(<List key={id}>{items.map(item => <li key={item.id}>{rich(item.text)}{nested(item)}</li>)}</List>);
        break;
      }
      case "heading_1": case "heading_2": case "heading_3": {
        const Heading = type === "heading_1" ? "h3" : type === "heading_2" ? "h4" : "h5";
        output.push(<div key={id}><Heading>{text}</Heading>{nested(block)}</div>);
        break;
      }
      case "toggle": output.push(<details key={id}><summary>{text}</summary>{nested(block)}</details>); break;
      case "quote": output.push(<blockquote key={id}>{text}{nested(block)}</blockquote>); break;
      case "callout": output.push(<div className="notion-callout" key={id}>{text}{nested(block)}</div>); break;
      case "code": output.push(<pre key={id}><code>{text}</code></pre>); break;
      case "divider": output.push(<hr key={id} />); break;
      case "to_do": output.push(<div key={id}><input type="checkbox" aria-label="Notion to-do" checked={block.checked} disabled /> {text}{nested(block)}</div>); break;
      case "table": output.push(<div className="notion-table" key={id}>{nested(block)}</div>); break;
      case "table_row": output.push(<div className="notion-table-row" key={id}>{block.cells?.map((cell, i) => <span key={i}>{rich(cell)}</span>)}</div>); break;
      case "column_list": output.push(<div className="notion-columns" key={id}>{nested(block)}</div>); break;
      case "column": output.push(<div key={id}>{nested(block)}</div>); break;
      default: output.push(<div key={id}><p>{text}</p>{nested(block)}</div>);
    }
  }
  return output;
}

export function NotionDocument({ blocks, limited, page, onError }: RenderContext & { blocks: NotionBlock[]; limited: boolean }) {
  return <div className="notion-document" onCopy={event => event.preventDefault()} onDragStart={event => event.preventDefault()}>
    {blocks.length ? <Blocks blocks={blocks} context={{ page, onError }} /> : !limited && <p>No page blocks.</p>}
    {limited && <p className="notion-limit">Partial view · Open in Notion for the complete page.</p>}
  </div>;
}
