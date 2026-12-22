import "@fontsource/martian-mono/latin-400.css";
import "./components/instrument/styles.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import { createRoot } from "react-dom/client";
import { Editor } from "./board/editor";
import { Review } from "./board/review";
import { Desktop } from "./board/desktop";

const root = createRoot(document.getElementById("root")!);
let navigation = 0;
function renderRoute() {
  if (location.pathname === "/desktop") root.render(<Desktop />);
  else root.render(location.hash.startsWith("#view") ? <Review key={++navigation} /> : <Editor compact />);
}
window.addEventListener("hashchange", renderRoute);
renderRoute();
