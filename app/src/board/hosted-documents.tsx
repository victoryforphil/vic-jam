import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import "./local-drafts.css";

export const hostedHost = "jam.victoryfor.dev";
export const hostedHint = `Opens ${hostedHost} in your browser, where you sign in. Local drafts stay on this computer, and nothing is uploaded.`;

export type Hosted = { open: () => void };
type Failure = { message: string; link?: string };

/**
 * Desktop only. The app opens one fixed address through its own narrow command and sends nothing:
 * not a board, a draft, a title, a token or a cookie. Failure is shown once, never retried silently.
 */
export function useHostedDocuments() {
  const [failure, setFailure] = useState<Failure>();
  const open = useCallback(async () => {
    setFailure(undefined);
    let link: string | undefined;
    try { link = await invoke<string>("documents_link"); } catch { /* The message below still helps. */ }
    if (!navigator.onLine) return setFailure({ message: "This computer looks offline, so the page wouldn’t load.", link });
    try {
      await invoke("open_documents");
    } catch {
      setFailure({ message: "Couldn’t open your browser.", link });
    }
  }, []);
  return { open: () => void open(), failure, dismiss: () => setFailure(undefined) };
}

/** The block in Local drafts and the same words in the File menu tooltip. */
export function HostedDocumentsAction({ hosted }: { hosted: Hosted }) {
  return (
    <section className="draft-hosted" aria-label="My documents on the web">
      <p>{hostedHint}</p>
      <Button variant="secondary" icon={<ExternalLink />} onClick={hosted.open}>Open My documents on the web</Button>
    </section>
  );
}

export function HostedFailure({ failure, dismiss }: { failure?: Failure; dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    setCopied("idle");
    if (failure && !dialog.current?.open) dialog.current?.showModal();
  }, [failure]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(failure!.link!);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <dialog className="local-drafts hosted-failure" ref={dialog} aria-labelledby="hosted-failure-heading" onClose={dismiss}
      onKeyDown={event => event.stopPropagation()}>
      <div className="draft-heading"><h2 id="hosted-failure-heading">Couldn’t open My documents</h2></div>
      <p role="alert">{failure?.message} Nothing was sent or changed.</p>
      {failure?.link && (
        <>
          <p>Paste this address into a browser, where you can sign in:</p>
          <code className="hosted-link" tabIndex={0}>{failure.link}</code>
        </>
      )}
      <div className="hosted-actions">
        {failure?.link && (
          <Button variant="secondary" icon={copied === "copied" ? <Check /> : <Copy />} onClick={() => void copy()}>
            {copied === "copied" ? "Copied" : "Copy link"}
          </Button>
        )}
        <Button variant="ghost" onClick={() => dialog.current?.close()}>Close</Button>
      </div>
      <p role="status">{copied === "copied" ? "Link copied." : copied === "failed" ? "Couldn’t copy. Select the address and copy it." : ""}</p>
    </dialog>
  );
}
