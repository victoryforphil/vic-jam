import { CircleCheck, CloudOff, LogIn, LogOut } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "../components/instrument/button";
import { Notice } from "../components/instrument/notice";
import { unsyncedDrawings } from "./cloud-access";
import { localOrigin, mainOrigin } from "./desktop-request";
import { desktopSession } from "./desktop-session";
import "./desktop-account.css";

export function useDesktopSession() {
  const session = desktopSession();
  return useSyncExternalStore(session.subscribe, session.state);
}

export const siteName = (origin = mainOrigin) => origin === localOrigin ? "local test site" : new URL(origin).host;
const drawings = (count: number) => count === 1 ? "1 cloud drawing" : `${count} cloud drawings`;

/** The browser pairing, wherever it is offered. Leaving the place that started it before it finishes cancels it. */
export function DesktopSignIn({ intro, ended }: { intro: ReactNode; ended: ReactNode }) {
  const session = desktopSession();
  const { phase, code, account, error } = useDesktopSession();
  const pending = phase === "opening" || phase === "waiting";
  const started = useRef(false);
  useEffect(() => () => { if (started.current) void session.cancel(); }, [session]);
  return <div className="desktop-sign-in">
    <p role="status">{phase === "checking" ? "Checking session…"
      : phase === "verifying" ? "Connecting…"
      : phase === "opening" ? "Opening your browser…"
      : phase === "waiting" ? "Complete any sign-in prompt, then enter this code in your browser within two minutes."
      : phase === "ended" ? account ? ended : "That sign-in wasn’t completed. Nothing changed. Sign in again to get a new code." : intro}</p>
    {phase === "waiting" && code && <input className="pair-code" aria-label="Pairing code" readOnly value={code}
      onFocus={event => event.currentTarget.select()} />}
    {pending ? <Button onClick={() => void session.cancel()}>Cancel</Button>
      : (phase === "signed-out" || phase === "ended") && <Button variant="primary" icon={<LogIn />} onClick={() => { started.current = true; void session.signIn(); }}>
        {phase === "ended" || error ? "Sign in again" : "Sign in"}</Button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

/** Signing out closes the open cloud drawing, so it asks first when edits haven't reached the cloud. */
export function DesktopSignOut() {
  const session = desktopSession();
  const [asking, setAsking] = useState<{ mine: number; unsafe: boolean }>();
  function start() {
    let mine = 0;
    try { ({ mine } = unsyncedDrawings()); } catch { /* Treated as nothing waiting; the open drawing still reports itself. */ }
    const unsafe = session.unsafe();
    if (mine || unsafe) setAsking({ mine, unsafe });
    else void session.signOut();
  }
  if (!asking) return <Button variant="secondary" icon={<LogOut />} onClick={start}>Sign out</Button>;
  return <div className="desktop-sign-out" role="group" aria-label="Confirm sign out">
    <p role="alert">{asking.unsafe
      ? "The open drawing has edits that couldn’t be stored on this computer. Signing out loses them. Save a JSON copy first."
      : `${drawings(asking.mine)} ${asking.mine === 1 ? "has" : "have"} edits that aren’t in the cloud yet. They stay on this computer, hidden, until you sign in again with this account.`}</p>
    <div>
      <Button variant="secondary" autoFocus onClick={() => setAsking(undefined)}>Stay signed in</Button>
      <Button variant="ghost" onClick={() => void session.signOut()}>{asking.unsafe ? "Sign out and lose them" : "Sign out"}</Button>
    </div>
  </div>;
}

/** Unsynced edits that belong to an account other than the one connected now. Says that they exist, and nothing else. */
export function HeldForOthers() {
  const { account } = useDesktopSession();
  let others = 0;
  try { ({ others } = unsyncedDrawings(account)); } catch { /* Nothing readable to report. */ }
  if (!others) return null;
  return <p className="settings-note"><CloudOff size={14} aria-hidden="true" /> {drawings(others)} {others === 1 ? "has" : "have"} unsynced edits on this computer. Sign in with the account that made them to see and sync them.</p>;
}

export function DesktopAccountPane() {
  const { phase, origin } = useDesktopSession();
  return <div className="desktop-account">
    {phase === "connected" ? <>
      <p className="desktop-connected" role="status"><CircleCheck aria-hidden="true" /> Connected to {siteName(origin)}</p>
      <p>Cloud drawings that you open from My documents save to your account as you edit. Keep both browser windows open. A connection lasts up to an hour, and edits made after it ends wait on this computer.</p>
      <DesktopSignOut />
      <p className="settings-note">Signing out closes the open cloud drawing and removes cloud titles and pictures from this app. It doesn’t sign you out of your browser or revoke review links.</p>
    </> : <DesktopSignIn
      intro={`Sign in through your browser to open and edit your ${siteName()} drawings here. Your password and cookies stay in the browser.`}
      ended="Disconnected. Unsynced edits are kept on this computer. Sign in again to continue." />}
    <p className="settings-note">Local drafts stay on this computer. Signing in never uploads or publishes them.</p>
    <HeldForOthers />
  </div>;
}

/** Shown over an open cloud drawing whose connection dropped. The drawing stays editable. */
export function DesktopReconnect({ keepLocal }: { keepLocal: () => void }) {
  const { phase } = useDesktopSession();
  if (phase === "connected" || phase === "checking") return null;
  return <section className="surface cloud-warning desktop-reconnect" aria-label="Cloud connection">
    <DesktopSignIn intro="Sign in to sync this drawing."
      ended={`Disconnected from ${siteName()}. You can keep drawing. Edits wait on this computer and sync when you sign in again.`} />
    <Button variant="ghost" onClick={keepLocal}>Keep as local draft</Button>
  </section>;
}

export function DesktopNotice({ text, dismiss }: { text: string; dismiss: () => void }) {
  return <div className="registration-notice" data-floating role="alert">
    <Notice tone="caution" title="Cloud drawing closed" icon={<CloudOff />} onDismiss={dismiss}>{text}</Notice>
  </div>;
}
