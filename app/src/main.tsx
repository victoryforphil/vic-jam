import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import { createRoot } from "react-dom/client";
import { Editor } from "./board/editor";
createRoot(document.getElementById("root")!).render(<Editor />);
