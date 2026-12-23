import { useEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { desktopRequest, localOrigin, mainOrigin, verifyDesktopSession } from "./desktop-request";
import "./share.css";

type Pair = {
  popup: Window;
  origin: string;
  code: string;
  /** Who the browser was signed in as when this desktop connected. */
  account?: string;
  phase: "opening" | "verifying" | "pairing" | "connected";
  lifetime: AbortController;
};

function closePair(pair: { current: Pair | null }) {
  const current = pair.current;
  pair.current = null;
  current?.lifetime.abort();
  current?.popup.close();
}

export function Desktop() {
  const pair = useRef<Pair | null>(null);
  const [state, setState] = useState<"idle" | "waiting" | "connected" | "ended">("idle");
  const [error, setError] = useState("");
  const supported = [mainOrigin, localOrigin].includes(location.origin);

  function disconnect(message = "") {
    closePair(pair);
    setState("ended");
    setError(message);
  }

  useEffect(() => {
    async function receive(event: MessageEvent) {
      const current = pair.current;
      if (!current || event.origin !== current.origin || event.source !== current.popup || typeof event.data !== "string") return;
      const { popup, origin, lifetime } = current;
      try {
        if (event.data === "disconnected") return disconnect("Session ended. Start again in Vic Jam.");
        if (event.data === "ready" && current.phase === "opening") {
          current.phase = "verifying";
          current.account = await verifyDesktopSession(AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]));
          if (pair.current !== current) return;
          current.phase = "pairing";
          popup.postMessage(current.code, origin);
          current.code = "";
        } else if (event.data === "connected" && current.phase === "pairing") {
          current.phase = "connected";
          setState("connected");
        } else if (current.phase === "connected") {
          const reply = await desktopRequest(event.data, lifetime.signal, current.account);
          if (pair.current === current) popup.postMessage(reply, origin);
        }
      } catch {
        if (pair.current === current) disconnect("Your site sign-in ended or changed, or the connection failed. Return to Vic Jam, choose Sign in, and complete any Access prompt.");
      }
    }
    const leave = () => { if (pair.current) disconnect(); };
    window.addEventListener("message", receive);
    window.addEventListener("pagehide", leave);
    const timer = setInterval(() => {
      if (pair.current?.popup.closed) disconnect("Connection window closed. Start again in Vic Jam.");
    }, 1000);
    return () => {
      window.removeEventListener("message", receive);
      window.removeEventListener("pagehide", leave);
      clearInterval(timer);
      closePair(pair);
    };
  }, []);

  useEffect(() => {
    if (state !== "waiting") return;
    const timer = setTimeout(() => disconnect("Connection timed out. Start again in Vic Jam."), 20_000);
    return () => clearTimeout(timer);
  }, [state]);

  return <main className="jam">
    <section className="surface review-message desktop-pair">
      <strong>Vic Jam · Connect desktop</strong>
      {!supported ? <p>The desktop connection is available only on the protected main site.</p> : <>
        {location.origin === localOrigin && <p>Local development · no Access sign-in</p>}
        {state === "connected" || state === "waiting" ? <>
          <p role="status">{state === "connected"
            ? "Connected. Keep both windows open and return to Vic Jam."
            : "Connecting… Allow the connection window to open."}</p>
          <Button onClick={() => disconnect()}>{state === "connected" ? "Disconnect" : "Cancel"}</Button>
        </> : <form onSubmit={event => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("code") as HTMLInputElement;
          const code = input.value.trim().toLowerCase();
          const port = Number(code.split("-")[0]);
          if (!/^\d{4,5}-[a-f0-9]{12}$/.test(code) || port < 1024 || port > 65535) {
            setError("Enter the full code shown in Vic Jam.");
            return;
          }
          const origin = "http://127.0.0.1:" + port;
          const popup = window.open(origin, "_blank", "popup,width=440,height=260");
          if (!popup) { setError("Allow pop-ups for this site and try again."); return; }
          input.value = "";
          pair.current = { popup, origin, code, phase: "opening", lifetime: new AbortController() };
          setError("");
          setState("waiting");
        }}>
          <p>{state === "ended" ? "Disconnected. " : ""}Only enter a code from your own desktop app.</p>
          <p>Connecting lets it use your site access to list, open, create, rename and edit your cloud documents, to manage review links, and to turn your agents’ access to a drawing on or off. It can’t delete drawings. Nothing on that computer uploads or publishes by itself.</p>
          <label>Code from Vic Jam<input name="code" required autoComplete="off" spellCheck={false} /></label>
          <Button type="submit" variant="primary">Connect desktop</Button>
        </form>}
        {error && <p role="alert">{error}</p>}
      </>}
    </section>
  </main>;
}
