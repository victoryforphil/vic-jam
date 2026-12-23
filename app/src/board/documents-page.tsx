import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useMemo } from "react";
import { AppMark } from "../components/app-mark";
import { useAppearance } from "./appearance";
import { MyDocuments } from "./documents";
import { cloudAccess } from "./cloud-access";
import { boardFiles } from "./files";
import { webNavigation } from "./web-board";
import "./documents-page.css";

/**
 * /documents: the signed-in library as the first thing on screen. It reads the list and, only on a click,
 * opens a board or starts a new one. Arriving here, reloading or leaving never creates a board, and never
 * touches the last-opened board or Recents.
 */
export function DocumentsPage({ navigate }: { navigate: Parameters<typeof webNavigation>[0] }) {
  const appearance = useAppearance();
  const web = useMemo(() => webNavigation(navigate), [navigate]);
  useEffect(() => {
    const before = document.title;
    document.title = "My documents · Vic Jam";
    return () => { document.title = before; };
  }, []);

  return (
    <main className="jam docs-shell" data-layout="compact">
      <MyDocuments brand={<span className="docs-brand"><AppMark surface={appearance.resolved} /><span>Vic Jam</span></span>} compact current={{ id: "", cloud: false }} list={web.list} open={web.open} onNew={place => isTauri() && place === "device" ? void web.newDraft() : web.newBoard()}
        setRemoved={(choice, removed) => (choice.kind === "cloud" ? cloudAccess().store : boardFiles).setRecentRemoved(choice.id, removed)} />
    </main>
  );
}
