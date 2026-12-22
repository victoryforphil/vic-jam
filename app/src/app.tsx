import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { Activity, Cpu, List, Radio, Terminal } from "lucide-react";
import { transport } from "./bridge";
import { dataQuality, linkState, NARROW_QUERY } from "./shell-state";
import { useBridge } from "./use-bridge";
import { useMediaQuery } from "./use-media-query";
import { useNow } from "./use-now";
import { EventList } from "./components/event-list";
import { HistoryPanel } from "./components/history-panel";
import type { WindowLength } from "./components/history-panel";
import { SourceList } from "./components/source-list";
import { AppBar } from "./components/shell/app-bar";
import { OfflineBanner } from "./components/shell/offline-banner";
import { ShellStatusBar } from "./components/shell/status-bar";
import { applyPreferences, savePreference, type Preferences } from "./components/shell/preferences";
import { views } from "./components/shell/views";
import type { View } from "./components/shell/views";
import { EmptyState } from "./components/instrument/empty-state";
import { Panel } from "./components/instrument/panel";

const DockLab = lazy(() => import("./components/dock-lab").then(module => ({ default: module.DockLab })));
const clock = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

export function App({ initialPreferences }: { initialPreferences: Preferences }) {
  const [view, setView] = useState<View>("dock");
  const [preferences, setPreferences] = useState(initialPreferences);
  const [seconds, setSeconds] = useState<WindowLength>("60");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hudSource, setHudSource] = useState("primary");
  const [paused, setPaused] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const previous = useRef({ paused: false, link: "connecting" });
  const { snapshot, receivedAt, error, events } = useBridge(paused, refresh);
  const now = useNow();
  const narrow = useMediaQuery(NARROW_QUERY);
  const ageMs = receivedAt === undefined ? undefined : Math.max(0, now - receivedAt);
  const fields = { hasSnapshot: Boolean(snapshot), error, paused, ageMs };
  const link = linkState(fields);
  const quality = dataQuality(fields);
  const page = views.find(item => item.id === view)!;
  const sources = snapshot?.sources ?? [];
  const live = sources.filter(source => source.state === "live").length;

  useLayoutEffect(() => {
    applyPreferences(preferences);
    const bar = document.querySelector(".deck-appbar");
    if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(bar).backgroundColor);
  }, [preferences]);

  useLayoutEffect(() => {
    const before = previous.current;
    if (before.paused !== paused) setAnnouncement(paused ? "Updates paused" : "Updates resumed");
    else if (before.link !== link && link === "online") setAnnouncement("Bridge connected");
    else if (before.link !== link && link === "offline") setAnnouncement("Bridge offline");
    previous.current = { paused, link };
  }, [link, paused]);

  function changePreference<K extends keyof Preferences>(name: K, value: Preferences[K]) {
    setPreferences(previous => ({ ...previous, [name]: value }));
    savePreference(name, value);
  }

  function refreshNow() {
    setRefresh(count => count + 1);
  }

  function toggleSource(id: string) {
    setHidden(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return <div className="deck">
    <a className="skip" href="#content">Skip to content</a>
    <AppBar views={views} view={view} onView={setView} link={link} quality={quality} now={now} paused={paused}
      canPause={Boolean(snapshot)} onPause={() => setPaused(value => !value)} onRefresh={refreshNow}
      preferences={preferences} onPreference={changePreference} narrow={narrow} />
    {error && <OfflineBanner error={error} ageMs={ageMs} paused={paused} onRetry={refreshNow} />}
    {view === "dock" ? <Suspense fallback={<main id="content" className="deck-content" data-view="dock" tabIndex={-1}>
      <h1 className="iu-sr">{page.heading}</h1>
      <EmptyState title="Loading dock workspace" state="loading" />
    </main>}>
      <DockLab sources={sources} hidden={hidden} seconds={seconds} events={events} at={snapshot?.generatedAt}
        onWindow={setSeconds} onToggle={toggleSource} quality={quality} ageMs={ageMs} error={error} transport={transport}
        onRefresh={refreshNow} hudSource={hudSource} onHudSource={setHudSource} narrow={narrow} />
    </Suspense> : <main id="content" className="deck-content" data-view={view} data-quality={quality} tabIndex={-1}>
      <h1 className="iu-sr">{page.heading}</h1>
      {view === "overview" && <div className="telemetry-band">
        <div><span><Cpu size={15} /> Transport</span><strong className="iu-data">{transport}</strong><small title="Bridge protocol">BRIDGE PROTOCOL {snapshot?.schemaVersion ?? "—"}</small></div>
        <div><span><Radio size={15} /> Live sources</span><strong className="iu-data">{live}<span className="metric-total"> / {sources.length}</span></strong><small title="Synthetic streams">SYNTHETIC STREAMS</small></div>
        <div><span><Activity size={15} /> Sample cadence</span><strong className="iu-data">1 <span className="metric-unit">Hz</span></strong><small title={paused ? "Polling paused" : "Polling interval"}>{paused ? "POLLING PAUSED" : "POLLING INTERVAL"}</small></div>
        <div><span><Terminal size={15} /> Last snapshot</span><strong className="iu-data">{snapshot ? clock.format(snapshot.generatedAt * 1000) : "—"}</strong><small title="Time in UTC">TIME IN UTC</small></div>
      </div>}
      {(view === "overview" || view === "sources") && <div className="monitor-grid">
        <HistoryPanel sources={sources} hidden={hidden} seconds={seconds} setSeconds={setSeconds}
          onToggle={toggleSource} quality={quality} ageMs={ageMs} error={error} transport={transport} onRefresh={refreshNow} />
        <Panel title="Sources" icon={<Radio size={17} />}
          actions={<span className="iu-label panel-count" title={`${sources.length} channels`}>{sources.length} channels</span>}>
          <SourceList sources={sources} hidden={hidden} onToggle={toggleSource} quality={quality} ageMs={ageMs}
            selected={hudSource} onSelect={setHudSource} />
          <p className="sources-note">Use a channel’s eye button to show or hide its trace.</p>
        </Panel>
      </div>}
      {(view === "overview" || view === "events") && <Panel title="Bridge events" icon={<List size={17} />}
        actions={<span className="iu-label panel-count" title="This session">This session</span>}>
        <EventList events={events} />
      </Panel>}
      {view === "guide" && <Panel title="Transport contract" icon={<Terminal size={17} />}>
        <div className="guide-body">
          <p>Explore the transport contract that powers this workspace. Both modes call the same Rust bridge and return a versioned snapshot.</p>
          <dl>
            <dt>Native desktop</dt><dd><code className="iu-data">bridge_snapshot</code> via Tauri IPC</dd>
            <dt>Web gateway</dt><dd><code className="iu-data">GET /api/snapshot</code> via same-origin HTTP</dd>
            <dt>Gateway readiness</dt><dd><code className="iu-data">GET /api/health</code></dd>
          </dl>
        </div>
      </Panel>}
    </main>}
    <ShellStatusBar link={link} transport={transport} live={live} total={sources.length} ageMs={ageMs} />
    <p className="iu-sr" role="status">{announcement}</p>
  </div>;
}
