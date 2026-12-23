import "@fontsource/martian-mono/latin-400.css";
import "./components/instrument/styles.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import { isTauri } from "@tauri-apps/api/core";
import { createRoot } from "react-dom/client";
import { Editor } from "./board/editor";
import { Review } from "./board/review";
import { Desktop } from "./board/desktop";
import { DesktopApp } from "./board/desktop-app";
import { DocumentsPage } from "./board/documents-page";
import { resumeWebBoard, WebBoard, webNavigation } from "./board/web-board";
import { webBoardRoute } from "./board/web-board-path";

const root = createRoot(document.getElementById("root")!);
let navigation = 0;
function navigate(path: string, key?: string, replace = false) {
  if (replace) history.replaceState({ webJournal: key }, "", path);
  else history.pushState({ webJournal: key }, "", path);
  // Home resumes with replace; keyed routes keep a local journal rather than opening a cloud copy.
  renderRoute(!replace && !key);
}
function renderRoute(explicitOpen = false) {
  const route = webBoardRoute(location.pathname, location.hash);
  if (location.pathname === "/desktop") root.render(<Desktop />);
  else if (route.kind === "review") root.render(<Review key={++navigation} />);
  else if (isTauri()) root.render(<DesktopApp />);
  else if (route.kind === "documents") root.render(<DocumentsPage key={++navigation} navigate={navigate} />);
  else if (route.kind === "cloud") root.render(<WebBoard key={++navigation} id={route.id}
    journalKey={history.state?.webJournal} explicitOpen={explicitOpen} navigate={navigate} />);
  else if (location.pathname !== "/" || location.search || !resumeWebBoard(navigate)) {
    root.render(<Editor key={++navigation} compact web={webNavigation(navigate)} />);
  }
}
window.addEventListener("hashchange", () => renderRoute());
window.addEventListener("popstate", () => renderRoute());
const arrival = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
renderRoute(arrival?.type === "navigate" && !history.state?.webJournal);
