import { FolderClock, X } from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Button } from "../components/instrument/button";
import type { Draft } from "./files";
import "./local-drafts.css";

type Props = {
  compact: boolean;
  current: string;
  list: () => Promise<Draft[]>;
  open: (id: string) => Promise<void>;
  controls?: Ref<{ show: () => void }>;
};

export function LocalDrafts({ compact, current, list, open, controls }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function show() {
    setError("");
    setDrafts([]);
    setBusy(true);
    dialog.current?.showModal();
    heading.current?.focus();
    try {
      setDrafts(await list());
    } catch {
      setError("Couldn’t read local drafts. Save a JSON copy before leaving this board.");
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(controls, () => ({ show: () => void show() }));

  async function switchDraft(id: string) {
    heading.current?.focus();
    setBusy(true);
    setError("");
    try {
      await open(id);
      dialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t open this draft.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button role={compact ? "menuitem" : undefined} variant="ghost" className="drafts-trigger" aria-label="Local drafts" title="Local drafts"
        aria-haspopup="dialog" onClick={show}>
        <FolderClock /> <span>{compact ? "Local drafts…" : "Drafts"}</span>
      </Button>
      {createPortal(
        <dialog className="local-drafts" aria-labelledby="draft-heading" aria-describedby="draft-privacy"
          ref={dialog} onKeyDown={event => event.stopPropagation()}
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <div className="draft-heading">
            <h2 id="draft-heading" ref={heading} tabIndex={-1}>Local drafts</h2>
            <Button variant="ghost" aria-label="Close drafts" disabled={busy}
              onClick={() => dialog.current?.close()}><X /></Button>
          </div>
          <p id="draft-privacy">Drafts are private to this site in your browser or to your desktop profile. Use Open for a JSON file.</p>
          {error && <p role="alert">{error}</p>}
          {!busy && !error && !drafts.length && <p>Start drawing to save your first draft here.</p>}
          <ul aria-busy={busy}>
            {drafts.map(draft => {
              const active = draft.id === current;
              const corrupt = draft.revision === null;
              return (
                <li key={draft.id}>
                  <Button variant="ghost" aria-current={active ? "true" : undefined}
                    disabled={active || corrupt || busy} onClick={() => switchDraft(draft.id)}>
                    <span className="draft-title">{draft.title || "Untitled"}</span>
                    {active && <span className="draft-current">Current</span>}
                    <small>Draft {draft.number} · {corrupt ? "Cannot open" : "Revision " + draft.revision}</small>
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
