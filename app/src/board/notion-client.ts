import { invoke, isTauri } from "@tauri-apps/api/core";
import { useLayoutEffect, useState } from "react";
import { localOrigin, mainOrigin } from "./desktop-request.ts";
import { notionLeaseMs, type NotionMode, type NotionPage, type NotionStatus } from "./notion.ts";

export type NotionScope = { board: string; node: string; viewer?: string };
const statuses: NotionStatus[] = ["unconfigured", "sign-in", "connect", "denied", "unavailable"];

export class NotionFailure extends Error {
  readonly status: NotionStatus;

  constructor(status: NotionStatus) {
    super("Notion unavailable.");
    this.status = status;
  }
}

const webOrigin = () => import.meta.env?.VITE_BOARD_SERVICE_ORIGIN || location.origin;

export async function openNotionSource(url?: string) {
  const target = url ?? (isTauri() ? await invoke<string>("sharing_status").then(origin => origin === localOrigin ? origin : mainOrigin)
    : webOrigin()) + "/api/notion/connect";
  if (isTauri()) await invoke("open_source", { url: target });
  else window.open(target, "_blank", "noopener,noreferrer");
}

async function post<T>(action: "link" | "read" | "session", input: object, signal?: AbortSignal, viewer?: string): Promise<T> {
  let errorCode: unknown;
  try {
    const path = "/api/notion/" + action;
    const body = JSON.stringify(input);
    let response;
    if (isTauri()) {
      if (!(await invoke<string>("sharing_status")).startsWith("http")) throw new NotionFailure("sign-in");
      const reply = JSON.parse(await invoke<string>("sharing_request", { body: JSON.stringify({ method: "POST", path, body }) }));
      response = new Response(reply.body, { status: reply.status });
    } else {
      response = await fetch(webOrigin() + path, {
        method: "POST", body, headers: { "Content-Type": "application/json", ...(viewer && { Authorization: "Bearer " + viewer }) },
        signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]),
        credentials: "same-origin", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
      });
    }
    const result = await response.json();
    if (response.ok) return result;
    errorCode = result?.error;
  } catch (error) {
    if (error instanceof NotionFailure) throw error;
  }
  throw new NotionFailure(statuses.find(status => status === errorCode) ?? "unavailable");
}

export const linkNotion = (url: string, options: { pending?: true; cloud?: string; signal?: AbortSignal }) =>
  post<{ ref: string }>("link", { url, pending: options.pending, cloud: options.cloud }, options.signal);
export const privateNotesSession = (signal?: AbortSignal) => post<{ owner: string; draftKey: string }>("session", {}, signal);

export function useNotionPage(ref: string | undefined, mode: NotionMode, scope?: NotionScope, wait = false) {
  const { board, node, viewer } = scope ?? {};
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify([ref, mode, board, node, viewer, retry, wait]);
  const [result, setResult] = useState<{ key: string; page?: NotionPage; status?: NotionStatus }>();

  useLayoutEffect(() => {
    if (!ref || wait) return;
    let pending: AbortController | undefined, timer: number | undefined;
    function clear() {
      pending?.abort();
      window.clearTimeout(timer);
      setResult(undefined);
    }
    function load() {
      clear();
      if (document.hidden) return;
      if (!navigator.onLine) { setResult({ key, status: "unavailable" }); return; }
      const request = new AbortController();
      pending = request;
      const input = board ? { ref, mode, scope: { board, node, view: !!viewer } } : { ref, mode };
      void post<NotionPage>("read", input, request.signal, viewer).then(page => {
        if (request.signal.aborted) return;
        setResult({ key, page });
        timer = window.setTimeout(load, notionLeaseMs);
      }, error => {
        if (!request.signal.aborted) setResult({ key, status: error instanceof NotionFailure ? error.status : "unavailable" });
      });
    }
    window.addEventListener("online", load);
    window.addEventListener("offline", load);
    window.addEventListener("focus", load);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", load);
    load();
    return () => {
      pending?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", load);
      window.removeEventListener("offline", load);
      window.removeEventListener("focus", load);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", load);
    };
  }, [key, ref, mode, board, node, viewer, wait]);

  return { ...(result?.key === key ? result : undefined), refresh: () => setRetry(value => value + 1) };
}
