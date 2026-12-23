import { useRef, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "../components/instrument/button";
import { cloudAccess } from "./cloud-access";
import { ShareDialog } from "./share";
import { boardPath } from "./web-board-path";

export function CloudShare({ id, close }: { id: string; close: () => void }) {
  const url = cloudAccess().origin + boardPath(id);
  const link = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState("");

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
  return <ShareDialog title="Share cloud board" close={close}>{() => <>
    <p>Anyone with this link and site access can edit after the board is saved to the cloud.</p>
    <input ref={link} readOnly aria-label="Board edit link" value={url} onFocus={event => event.target.select()} />
    <div className="share-actions">
      <Button variant="primary" onClick={copy}><Copy /> Copy edit link</Button>
      <span role="status">{feedback}</span>
    </div>
  </>}</ShareDialog>;
}
