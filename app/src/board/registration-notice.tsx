import { CloudOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "../components/instrument/button";
import { Notice } from "../components/instrument/notice";
import { sharedRegistration, type LibraryRegistration } from "./library-registration";
import "./documents.css";

// Shown while a created or opened board could not be added to My documents. The board itself is saved and open.
export function RegistrationNotice({ registration = sharedRegistration(), onRetried, floating = false }: {
  registration?: LibraryRegistration;
  onRetried?: () => void;
  floating?: boolean;
}) {
  const { pending, retrying } = useSyncExternalStore(registration.subscribe, registration.state);
  if (!pending.length) return null;
  const signin = pending.some(row => row.reason === "signin");
  const names = pending.slice(0, 3).map(row => `“${row.title || "Untitled"}”`).join(", ") + (pending.length > 3 ? ` and ${pending.length - 3} more` : "");
  return (
    <div className="registration-notice" data-floating={floating || undefined} role="alert">
      <Notice tone="caution" title="Not added to My documents yet" icon={<CloudOff />}
        actions={<>
          <Button variant="secondary" loading={retrying ? true : undefined} onClick={() => void registration.retry().then(onRetried)}>Retry</Button>
          <Button variant="ghost" disabled={retrying} onClick={() => pending.forEach(row => registration.dismiss(row.id))}>Dismiss</Button>
        </>}>
        {names} {pending.length === 1 ? "is" : "are"} saved and open, but {signin ? "your sign-in couldn’t be confirmed" : "My documents couldn’t be reached"}, so
        {pending.length === 1 ? " it" : " they"} won’t appear on your other devices until you retry.
      </Notice>
    </div>
  );
}
