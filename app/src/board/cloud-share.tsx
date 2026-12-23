import { useLayoutEffect, useRef, useState } from "react";
import { Copy, X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { cloudAccess } from "./cloud-access";
import { boardPath } from "./web-board-path";

export function CloudShare({ id, close }: { id: string; close: () => void }) {
  const url = cloudAccess().origin + boardPath(id);
  const link = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [feedback, setFeedback] = useState("");
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  function dismiss() {
    dialog.current?.close();
    close();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("Edit link copied.");
    } catch {
      link.current?.focus();
      link.current?.select();
      setFeedback("Copy the selected address to share it.");
    }
  }
  return <dialog ref={dialog} className="surface share" aria-labelledby="cloud-share-heading"
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); dismiss(); }}>
    <header className="share-header share-row">
      <h2 id="cloud-share-heading">Share cloud board</h2>
      <Button variant="ghost" iconOnly icon={<X />} aria-label="Close sharing" onClick={dismiss} />
    </header>
    <div className="share-body">
      <p>Anyone with this link and site access can edit after the board is saved to the cloud.</p>
      <input ref={link} readOnly aria-label="Board edit link" value={url} onFocus={event => event.target.select()} />
      <div className="share-actions">
        <Button variant="primary" onClick={copy}><Copy /> Copy edit link</Button>
        <span role="status">{feedback}</span>
      </div>
    </div>
  </dialog>;
}