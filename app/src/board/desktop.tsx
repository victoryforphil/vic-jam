import { useEffect, useRef, useState } from "react";
import { Button } from "../components/instrument/button";
import { desktopRequest, localOrigin, mainOrigin } from "./desktop-request";
import "./share.css";

type Pair = { popup: Window; origin: string; code: string; connected: boolean };

export function Desktop() {
  const pair = useRef<Pair | null>(null);
  const [state, setState] = useState<"idle" | "waiting" | "connected" | "ended">("idle");
  const [error, setError] = useState("");
  const supported = [mainOrigin, localOrigin].includes(location.origin);

  function disconnect(message = "") {
    const current = pair.current;
    pair.current = null;
    current?.popup.postMessage("disconnect", current.origin);
    setState("ended");
    setError(message);
  }

  useEffect(() => {
    async function receive(event: MessageEvent) {
      const current = pair.current;
      if (!current || event.origin !== current.origin || event.source !== current.popup) return;
      const { popup, origin } = current;
      try {
        if (event.data === "disconnected") return disconnect("Session ended. Start again in Vic Jam.");
        if (event.data === "ready" && current.code) {
          const response = await fetch("/api/desktop-session", {
            redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
          });
          if (response.status !== 204) throw new Error();
          if (pair.current === current) popup.postMessage(current.code, origin);
          current.code = "";
        } else if (event.data === "connected" && !current.code) {
          current.connected = true;
          setState("connected");
        } else if (current.connected) {
          const reply = await desktopRequest(event.data);
          if (pair.current === current) popup.postMessage(reply, origin);
        }
      } catch {
        if (pair.current === current) disconnect("Check your connection and sign in again from Vic Jam.");
      }
    }
    window.addEventListener("message", receive);
    const timer = setInterval(() => {
      if (pair.current?.popup.closed) disconnect("Sharing window closed. Start again in Vic Jam.");
    }, 1000);
    return () => {
      window.removeEventListener("message", receive);
      clearInterval(timer);
      pair.current?.popup.close();
    };
  }, []);

  useEffect(() => {
    if (state !== "waiting") return;
    const timer = setTimeout(() => disconnect("Connection timed out. Start again in Vic Jam."), 20_000);
    return () => clearTimeout(timer);
  }, [state]);

  return <main className="jam">
    <section className="surface review-message desktop-pair">
      <strong>Vic Jam · Desktop sharing</strong>
      {!supported ? <p>Desktop sharing is available only on the protected main site.</p> : <>
        {location.origin === localOrigin && <p>Local development · no Access sign-in</p>}
        {state === "connected" || state === "waiting" ? <>
          <p role="status">{state === "connected"
            ? "Connected. Keep both windows open and return to Vic Jam to publish."
            : "Connecting… Allow the sharing window to open."}</p>
          <Button onClick={() => disconnect()}>{state === "connected" ? "Disconnect" : "Cancel"}</Button>
        </> : <form onSubmit={event => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("code") as HTMLInputElement;
          const code = input.value.trim().toLowerCase();
          const port = Number(code.split("-")[0]);
          if (!/^\d{4,5}-[a-f0-9]{12}$/.test(code) || port < 1024 || port > 65535) {
            setError("Enter the full code shown in Share.");
            return;
          }
          const origin = "http://127.0.0.1:" + port;
          const popup = window.open(origin, "_blank", "popup,width=440,height=260");
          if (!popup) { setError("Allow pop-ups for this site and try again."); return; }
          input.value = "";
          pair.current = { popup, origin, code, connected: false };
          setError("");
          setState("waiting");
        }}>
          <p>{state === "ended" ? "Disconnected. " : ""}Only enter a code from your own desktop app. Connecting lets it use your site access to share boards. Nothing publishes automatically.</p>
          <label>Code from Share<input name="code" required autoComplete="off" spellCheck={false} /></label>
          <Button type="submit" variant="primary">Connect desktop</Button>
        </form>}
        {error && <p role="alert">{error}</p>}
      </>}
    </section>
  </main>;
}
