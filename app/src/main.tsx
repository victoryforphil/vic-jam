import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/martian-mono/latin-400.css";
import "@fontsource/martian-mono/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "@fontsource/ibm-plex-sans-condensed/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/b612/latin-400.css";
import "@fontsource/b612/latin-700.css";
import "@fontsource/b612-mono/latin-400.css";
import "@fontsource/b612-mono/latin-700.css";
import "./components/instrument/styles.css";
import "./styles/index.css";
import { isTauri } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { applyPreferences, startingPreferences } from "./components/shell/preferences";

const root = document.documentElement;
const preferences = startingPreferences();
applyPreferences(preferences);
root.dataset.shell = isTauri() && navigator.userAgent.includes("Mac") ? "tauri-macos" : "web";

createRoot(document.getElementById("root")!).render(<StrictMode><App initialPreferences={preferences} /></StrictMode>);
