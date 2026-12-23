import { useEffect, useState } from "react";
import { Button } from "../components/instrument/button";
import { useAppearance } from "./appearance";
import { boardService, BoardServiceError } from "./cloud";
import { parseReview } from "./sharing";
import type { Board } from "./model";
import { Editor } from "./editor";

export function Review() {
  const [board, setBoard] = useState<Board>();
  const [section, setSection] = useState<string>();
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);
  useAppearance(); // The loading and error pages show before any editor applies the theme.
  useEffect(() => {
    const grant = parseReview(location.hash);
    if (!grant) {
      setError("This review link is incomplete. Ask the owner for a new link.");
      return;
    }
    setSection(grant.section);
    async function load(id: string, token: string) {
      try {
        setBoard(await boardService().view(id, token));
      } catch (reason) {
        if (reason instanceof BoardServiceError && reason.status === 410) return setDeleted(true);
        setError(reason instanceof BoardServiceError && [401, 403].includes(reason.status)
          ? "This link is invalid or revoked. Ask the owner for a new link."
          : "We couldn’t open this board. Check your connection and site access, then try again.");
      }
    }
    void load(grant.id, grant.token);
  }, []);

  if (board) return <Editor review={board} section={section} />;
  return (
    <main className="jam">
      <section className="surface review-message" role="status">
        <strong>{deleted ? "This drawing was deleted" : error ? "Review unavailable" : "Opening shared board…"}</strong>
        {deleted && <>
          <p>Its creator deleted it for everyone, so this link no longer opens it.</p>
          <Button variant="primary" onClick={() => location.replace("/")}>Return to my board</Button>
        </>}
        {error && <>
          <p>{error}</p>
          <Button variant="primary" onClick={() => location.reload()}>Try again</Button>
          <Button variant="ghost" onClick={() => location.replace("/")}>Return to my board</Button>
        </>}
      </section>
    </main>
  );
}
