import { FolderClock, X } from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/instrument/button";
import type { Draft } from "./files";
import "./local-drafts.css";

export type BoardChoice = (Draft & { kind: "local" }) |
  { kind: "cloud"; id: string; title: string } |
  { kind: "recovery"; id: string; key: string; title: string };

type Props = {
  compact: boolean;
  web: boolean;
  current: { id: string; cloud: boolean; key?: string };
  list: () => Promise<BoardChoice[]>;
  open: (choice: BoardChoice) => Promise<void>;
  controls?: Ref<{ show: () => void }>;
};

export function LocalDrafts({ compact, web, current, list, open, controls }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [drafts, setDrafts] = useState<BoardChoice[]>([]);
  const title = web ? "Recent boards" : "Local drafts";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const showingRecovery = drafts.some(draft => draft.kind === "recovery" && draft.key === current.key);

  async function show() {
    setError("");
    setDrafts([]);
    setBusy(true);
    dialog.current?.showModal();
    heading.current?.focus();
    try {
      setDrafts(await list());
    } catch {
      setError("Couldn’t read boards from this profile. Save a JSON copy before leaving this board.");
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(controls, () => ({ show: () => void show() }));

  async function switchDraft(choice: BoardChoice) {
    heading.current?.focus();
    setBusy(true);
    setError("");
    try {
      await open(choice);
      dialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t open this draft.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button role={compact ? "menuitem" : undefined} variant="ghost" className="drafts-trigger" aria-label={title} title={title}
        aria-haspopup="dialog" onClick={show}>
        <FolderClock /> <span>{web ? "Recent boards…" : compact ? "Local drafts…" : "Drafts"}</span>
      </Button>
      {createPortal(
        <dialog className="local-drafts" aria-labelledby="draft-heading" aria-describedby="draft-privacy"
          ref={dialog} onKeyDown={event => event.stopPropagation()}
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <div className="draft-heading">
            <h2 id="draft-heading" ref={heading} tabIndex={-1}>{title}</h2>
            <Button variant="ghost" aria-label={web ? "Close recent boards" : "Close drafts"} disabled={busy}
              onClick={() => dialog.current?.close()}><X /></Button>
          </div>
          <p id="draft-privacy">{web ? "Cloud boards open for editing with site access. Local drafts and recovery copies stay in this browser." :
            "Drafts are private to this site in your browser or to your desktop profile. Use Open for a JSON file."}</p>
          {error && <p role="alert">{error}</p>}
          {!busy && !error && !drafts.length && <p>Start drawing to save your first draft here.</p>}
          <ul aria-busy={busy}>
            {drafts.map(draft => {
              const active = draft.kind === "recovery" ? draft.key === current.key :
                !showingRecovery && draft.id === current.id && (draft.kind === "cloud") === current.cloud;
              const corrupt = draft.kind === "local" && draft.revision === null;
              const detail = draft.kind === "cloud" ? "Cloud board" : draft.kind === "recovery" ? "Unsynced recovery draft" :
                `${web ? "Local draft" : "Draft"} ${draft.number} · ${corrupt ? "Cannot open" : "Revision " + draft.revision}`;
              return (
                <li key={draft.kind === "recovery" ? draft.key : draft.kind + draft.id}>
                  <Button variant="ghost" aria-current={active ? "true" : undefined}
                    disabled={active || corrupt || busy} onClick={() => switchDraft(draft)}>
                    <span className="draft-title">{draft.title || "Untitled"}</span>
                    {active && <span className="draft-current">Current</span>}
                    <small>{detail}</small>
                  </Button>
                </li>
              );
            })}
          </ul>
        </dialog>,
        document.body,
      )}
    </>
  );
}
