import { useCallback, useEffect, useMemo, useState } from "react";
import { DesktopNotice, useDesktopSession } from "./desktop-account";
import { desktopSession } from "./desktop-session";
import { DocumentsPage } from "./documents-page";
import { Editor } from "./editor";
import { finishImageCleanup } from "./image-use";
import { WebBoard, webNavigation } from "./web-board";
import { webBoardRoute } from "./web-board-path";

type Route = { turn: number; path: string; key?: string; explicit: boolean; account?: string };

/**
 * The desktop starts on local drafts, signed in or not. A cloud drawing opens only from an explicit choice, and
 * only for the account that chose it. The window never leaves the packaged app: this router is state, not an address.
 */
export function DesktopApp() {
  const { phase, account } = useDesktopSession();
  const [route, setRoute] = useState<Route>({ turn: 0, path: "/", explicit: false });
  const [notice, setNotice] = useState("");
  const navigate = useCallback((path: string, key?: string, replace = false) => {
    setNotice("");
    setRoute(({ turn }) => ({ turn: turn + 1, path, key, explicit: !replace && !key, account: desktopSession().state().account }));
  }, []);
  const local = useMemo(() => webNavigation(navigate), [navigate]);
  const target = webBoardRoute(route.path, "");
  // Signed out, or someone else signed in. Unsynced edits are already stored for the account that made them.
  const foreign = target.kind === "cloud" && route.account !== account;

  useEffect(() => {
    if (!foreign) return;
    navigate("/");
    if (account) setNotice("You signed in with a different account. Any unsynced edits to that drawing are kept on this computer for the account that made them.");
  }, [foreign, account, navigate]);

  // At startup and after signing out, remove cloud pictures that no local draft or unsynced edit uses.
  useEffect(() => {
    if (phase !== "signed-out") return;
    // Give a closing editor a moment to let go of its images.
    const timer = setTimeout(() => void finishImageCleanup().catch(() => {}), 500);
    return () => clearTimeout(timer);
  }, [phase]);

  if (foreign) return null;
  return <>
    {target.kind === "cloud" ? <WebBoard key={route.turn} id={target.id} journalKey={route.key} explicitOpen={route.explicit} navigate={navigate} />
      : target.kind === "documents" ? <DocumentsPage key={route.turn} navigate={navigate} />
      : <Editor key={route.turn} compact web={local} />}
    {notice && <DesktopNotice text={notice} dismiss={() => setNotice("")} />}
  </>;
}
