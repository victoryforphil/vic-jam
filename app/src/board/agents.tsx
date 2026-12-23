import { invoke, isTauri } from "@tauri-apps/api/core";
import { Bot, Check, Copy, Download, RefreshCw, Unplug } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { Status, type StatusTone } from "../components/instrument/status";
import { agentSetup, connectorFile, connectorPath, timeLeft, type AgentAccess, type AgentScope } from "./agent-access";
import { boardGuide } from "./board-guide";
import { BoardServiceError } from "./cloud";
import { cloudAccess } from "./cloud-access";
import { DesktopSignIn, siteName, useDesktopSession } from "./desktop-account";
import { mainOrigin } from "./desktop-request";
import { ShareDialog } from "./share";
import { webBoardId } from "./web-board-path";
import "./agents.css";

const scopes: { value: AgentScope; label: string }[] = [{ value: "read", label: "Read" }, { value: "edit", label: "Edit" }];
const clock = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function State({ tone, label, children, action }: { tone: StatusTone; label: string; children: ReactNode; action?: ReactNode }) {
  return <section className="agent-state" aria-label="Agent access">
    <div><p role="status"><Status tone={tone}>{label}</Status></p>{children}</div>
    {action}
  </section>;
}

/** The text stays visible and selectable, so copy never has to work. `folded` text shows only if copying fails. */
function CopyBlock({ label, action, text, folded }: { label: string; action: string; text: string; folded?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      timer.current = setTimeout(() => setState("idle"), 4000);
    } catch {
      setState("failed");
    }
  }

  return <div className="agent-copy">
    {(!folded || state === "failed") && <pre tabIndex={0} role="group" aria-label={label}>{text}</pre>}
    <div>
      <Button variant="secondary" icon={state === "copied" ? <Check /> : <Copy />} onClick={() => void copy()}>{action}</Button>
      <span role="status">{state === "copied" ? "Copied." : state === "failed" ? "Couldn’t copy. Select the text above and copy it." : ""}</span>
    </div>
  </div>;
}

function failure(reason: unknown, changing: boolean) {
  const status = reason instanceof BoardServiceError ? reason.status : undefined;
  if (status === 404) return "This drawing isn’t in the cloud yet, or this site doesn’t offer agent access. Wait for “Saved to cloud”, then try again.";
  if (status === 410) return "This drawing was deleted, so agents can’t reach it.";
  if (status === 401 || status === 403) return "Your sign-in ended or can’t manage this drawing. Sign in again, then try again.";
  return changing
    ? "Couldn’t confirm that change. It may or may not have been applied. Check again."
    : "Couldn’t reach Vic Jam. Check your connection and sign-in, then try again.";
}

function AccessControls({ id }: { id: string }) {
  const [access, setAccess] = useState<AgentAccess>();
  const [choice, setChoice] = useState<AgentScope>("read");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"check" | "allow" | "off" | undefined>("check");
  const [now, setNow] = useState(Date.now);
  const refresh = useRef<HTMLButtonElement>(null);
  // Only the latest answer counts, and none after the pane closes.
  const turn = useRef(0);

  async function run(kind: "check" | "allow" | "off", scope?: AgentAccess["scope"]) {
    const mine = ++turn.current;
    setBusy(kind);
    setError("");
    try {
      const next = await cloudAccess().boards.agentAccess(id, scope);
      if (mine !== turn.current) return;
      setAccess(next);
      setNow(Date.now());
      if (next.scope !== "off") setChoice(next.scope);
    } catch (reason) {
      if (mine !== turn.current) return;
      // What was last known may be wrong now, so nothing claims it.
      setAccess(undefined);
      setError(failure(reason, !!scope));
    }
    // The button that turned access off is gone now. Focus moves to the one that only checks, never the one that allows.
    flushSync(() => setBusy(undefined));
    if (kind === "off") refresh.current?.focus();
  }

  useEffect(() => {
    void run("check");
    return () => { turn.current++; };
  }, [id]);

  const active = !!access && access.scope !== "off" && access.expiresAt > now;
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(30_000, access.expiresAt - now));
    return () => clearTimeout(timer);
  }, [active, access, now]);

  const expired = !!access && access.scope !== "off" && !active;
  const [tone, label]: [StatusTone, string] = active ? ["nominal", access.scope === "edit" ? "Agents can edit" : "Agents can read"]
    : expired ? ["caution", "Expired"] : access ? ["neutral", "Off"] : busy ? ["neutral", "Checking…"] : ["caution", "Unknown"];
  const verb = choice === "edit" ? "editing" : "reading";

  return <>
    <State tone={tone} label={label} action={
      <Button ref={refresh} variant="ghost" iconOnly icon={<RefreshCw />} aria-label="Check agent access again" title="Check again"
        loading={busy === "check"} disabled={!!busy && busy !== "check"} onClick={() => void run("check")} />}>
      {active ? <p>Until <time dateTime={new Date(access.expiresAt).toISOString()}>{clock.format(access.expiresAt)}</time> · {timeLeft(access.expiresAt, now)}</p>
        : expired ? <p>The 24 hours are over. Allow access again to continue.</p>
        : access && <p>No agent can use your account to open this drawing.</p>}
      {error && <p role="alert">{error}</p>}
    </State>
    <div className="settings-choice">
      <div><span>Agents may</span><p>{choice === "edit"
        ? "Read this drawing’s graph, and preview and save changes. Everyone sees saved changes, and Undo here can’t reverse them. Save a JSON copy first."
        : "Read this drawing’s graph: layout, labels, text, code and tables. They can’t change anything."}</p></div>
      <SegmentedControl label="Agents may" choices={scopes} value={choice} onChange={setChoice} disabled={!access || !!busy} />
    </div>
    <div className="agent-actions">
      <Button variant="primary" icon={<Bot />} loading={busy === "allow"} disabled={!access || (!!busy && busy !== "allow")} onClick={() => void run("allow", choice)}>
        {!active ? `Allow ${verb} for 24 hours` : access.scope === choice ? "Renew for 24 hours" : `Change to ${verb} for 24 hours`}
      </Button>
      {/* Also offered when the state is unknown, because turning access off is always safe. */}
      {(active || (!access && !busy) || busy === "off") && <Button variant="secondary" icon={<Unplug />} loading={busy === "off"}
        disabled={!!busy && busy !== "off"} onClick={() => void run("off", "off")}>Disconnect agents</Button>}
    </div>
    <p className="settings-note">The graph leaves out image contents, link destinations and the body of notes. Of a floating note, it has the first line. What an agent reads goes to its AI provider.</p>
    <p className="settings-note">This covers only this drawing, for agents signed in as you on any computer.</p>
  </>;
}

function ConnectorDownload() {
  const [failed, setFailed] = useState(false);
  if (!isTauri()) {
    return <a className="iu-button iu-button-secondary" data-variant="secondary" href={connectorPath} download={connectorFile}>
      <span className="iu-button-icon" aria-hidden="true"><Download /></span><span className="iu-button-label">Download connector</span>
    </a>;
  }
  const url = mainOrigin + connectorPath;
  return <>
    <Button variant="secondary" icon={<Download />} onClick={() => {
      setFailed(false);
      invoke("open_source", { url }).catch(() => setFailed(true));
    }}>Download in your browser</Button>
    <p>If your browser shows text instead, save that page as {connectorFile}.</p>
    {failed && <p role="alert">Couldn’t open your browser. Go to {url}</p>}
  </>;
}

function AgentSteps({ id, revision }: { id: string; revision: number }) {
  const setup = agentSetup(id);
  return <section className="agent-setup" aria-labelledby="agent-setup">
    <h4 id="agent-setup">Connect Codex</h4>
    <p>You need Node 22 or newer, cloudflared, and this same Vic Jam account. Nothing you copy here contains a password or token.</p>
    <ol>
      <li><h5>Download the connector</h5>
        <p>Keep it in your Downloads folder as {connectorFile}.</p>
        <ConnectorDownload /></li>
      <li><h5>Add it to Codex</h5>
        <p>Run this in a terminal on macOS or Linux. It adds {setup.name}, for this drawing only.</p>
        <CopyBlock label="Setup command" action="Copy command" text={setup.command} /></li>
      <li><h5>Start a new chat and check it</h5>
        <p>A chat that was already open won’t see the new tools. Paste this into a new one. The agent should report revision {revision}, or a newer one if the drawing has changed, and labels you recognize. Its first call may open your browser to sign in.</p>
        <CopyBlock label="Agent prompt" action="Copy prompt" text={setup.prompt} /></li>
    </ol>
    <details>
      <summary>Other agents and Windows</summary>
      <p>Add this to your client’s MCP settings. Replace the path with the full path of the connector you saved.</p>
      <CopyBlock label="MCP configuration" action="Copy configuration" text={setup.config} />
    </details>
    <details>
      <summary>Tools and board skill</summary>
      <dl>
        <div><dt>board_guide</dt><dd>Explains the drawing format and rules</dd></div>
        <div><dt>board_graph</dt><dd>Reads the drawing’s graph</dd></div>
        <div><dt>board_preview</dt><dd>Tries a change without saving it. Needs Edit</dd></div>
        <div><dt>board_commit</dt><dd>Saves a change. Needs Edit</dd></div>
      </dl>
      <p>Agents get the skill from board_guide. Copy it only if your agent keeps its own skill files.</p>
      <CopyBlock label="Board skill" action="Copy skill" text={boardGuide} folded />
    </details>
    <p>To remove the connector later, run <code>{setup.remove}</code>. Disconnecting here stops access either way.</p>
  </section>;
}

export function AgentsPane({ id, revision, cloud }: { id: string; revision: number; cloud: boolean }) {
  const { phase } = useDesktopSession();
  if (!cloud) return <div className="agents">
    <State tone="neutral" label="Not available for local drafts">
      <p>Agents reach drawings through your Vic Jam account, and this one is only on this device. Open or create a cloud drawing in My documents, then come back here.</p>
    </State>
  </div>;
  if (isTauri() && phase !== "connected") return <div className="agents">
    <State tone="caution" label="Disconnected">
      <p>Sign in to see or change agent access. Access that you already allowed keeps working until it expires.</p>
    </State>
    <DesktopSignIn intro={`Sign in to ${siteName()} through your browser.`} ended="This app’s connection to your browser ended." />
  </div>;
  const { origin } = cloudAccess();
  if (origin !== mainOrigin || !webBoardId.test(id)) return <div className="agents">
    <State tone="neutral" label="Not available here">
      <p>Agents can connect only to cloud drawings on {siteName()}. This drawing is on {new URL(origin).host}.</p>
    </State>
  </div>;
  return <div className="agents">
    <AccessControls key={id} id={id} />
    <AgentSteps id={id} revision={revision} />
  </div>;
}

/** A review link has no Settings and no account behind it, so this only says why. */
export function ReviewAgents({ close }: { close: () => void }) {
  return <ShareDialog title="Agent access" closeLabel="Close agent access" close={close}>{() =>
    <p>Not available in a review link. It is view only and doesn’t sign an agent in. Whoever can edit this drawing in Vic Jam can allow agents there, under Settings.</p>
  }</ShareDialog>;
}
