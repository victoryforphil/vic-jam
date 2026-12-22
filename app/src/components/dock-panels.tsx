import { createContext, useContext, useState } from "react";
import type { Source } from "../bridge";
import { formatShortAge, type Quality } from "../shell-state";
import type { BridgeEvent } from "../use-bridge";
import { EventList } from "./event-list";
import { HistoryPanel, type WindowLength } from "./history-panel";
import { FilterInput } from "./instrument/controls";
import { Select } from "./instrument/fields";
import { formatReadingParts } from "./instrument/format";
import { Inspector } from "./instrument/inspector";
import { InstrumentDisplay } from "./instrument/instrument-display";
import { Panel } from "./instrument/panel";
import { Readout, ReadoutGrid } from "./instrument/readout";
import { levelLimits, sourceCode } from "./panel-data";
import { matchesSourceQuery, SourceList } from "./source-list";

export interface DockPanelState {
  sources: readonly Source[];
  hidden: ReadonlySet<string>;
  seconds: WindowLength;
  events: readonly BridgeEvent[];
  onWindow: (value: WindowLength) => void;
  onToggle: (id: string) => void;
  at?: number;
  quality: Quality;
  ageMs?: number;
  error: string;
  transport: string;
  onRefresh: () => void;
  hudSource: string;
  onHudSource: (id: string) => void;
}

const DockPanelContext = createContext<DockPanelState | null>(null);
export const DockPanelProvider = DockPanelContext.Provider;

function useDockPanel() {
  const panel = useContext(DockPanelContext);
  if (panel === null) throw new Error("Dock panels require a state provider.");
  return panel;
}

const frameTime = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

function Signals() {
  const { sources, hidden, seconds, onWindow, onToggle, quality, ageMs, error, transport, onRefresh } = useDockPanel();
  return <HistoryPanel docked sources={sources} hidden={hidden} seconds={seconds} setSeconds={onWindow}
    onToggle={onToggle} quality={quality} ageMs={ageMs} error={error} transport={transport} onRefresh={onRefresh} />;
}

function Sources() {
  const { sources, hidden, onToggle, quality, ageMs, at, transport, hudSource, onHudSource } = useDockPanel();
  const [query, setQuery] = useState("");
  const source = sources.find(item => item.id === hudSource) ?? sources[0];
  const count = sources.filter((item, index) => matchesSourceQuery(item, index, query)).length;
  const samples = source?.samples.slice(-60) ?? [];
  const age = ageMs === undefined ? undefined : ageMs / 1000;
  const minimum = samples.length ? Math.min(...samples) : undefined;
  const maximum = samples.length ? Math.max(...samples) : undefined;
  const mean = samples.length ? samples.reduce((sum, value) => sum + value, 0) / samples.length : undefined;
  const code = source ? sourceCode(source, sources.indexOf(source)) : "";
  return <Panel variant="strip" title="Sources" className="deck-dock-panel source-panel" data-quality={quality} tools={
    <FilterInput label="Filter sources" size="sm" value={query} onChange={setQuery} count={count} />
  }>
    <SourceList sources={sources} hidden={hidden} onToggle={onToggle} quality={quality} ageMs={ageMs}
      query={query} selected={source?.id} onSelect={onHudSource} />
    {source && <>
      <div className="source-selection iu-label">Selected <span className="iu-data">{code}</span></div>
      <Readout label={code + " level"} size="lg" value={source.value} unit="dB" unitLabel="decibels" limits={levelLimits}
        quality={quality === "stale" ? "stale" : "live"} age={age} />
      <Inspector label="Selected source details" groups={[
        { key: "stream", label: "Stream", fields: [
          { key: "identifier", label: "Identifier", value: source.id, kind: "mono" },
          { key: "transport", label: "Transport", value: transport },
          { key: "rate", label: "Sample cadence", value: 1, unit: "Hz" },
          { key: "last", label: "Last frame (UTC)", value: at === undefined ? "—" : frameTime.format(at * 1000), kind: "mono" },
        ] },
        { key: "stats", label: "Last 60 samples", fields: [
          { key: "min", label: "Minimum", value: formatReadingParts(minimum).value, unit: "dB", kind: "numeric" },
          { key: "mean", label: "Mean", value: formatReadingParts(mean).value, unit: "dB", kind: "numeric" },
          { key: "max", label: "Maximum", value: formatReadingParts(maximum).value, unit: "dB", kind: "numeric" },
          { key: "caut", label: "At or above caution", value: samples.filter(value => value >= levelLimits.cautionHigh).length, unit: "s" },
        ] },
      ]} />
    </>}
  </Panel>;
}

const signalZones = [
  { from: levelLimits.cautionHigh, to: levelLimits.warningHigh, level: "caution" },
  { from: levelLimits.warningHigh, to: 120, level: "warning" },
] as const;

function Attitude() {
  const { at, sources, quality, ageMs, hudSource, onHudSource } = useDockPanel();
  const source = sources.find(item => item.id === hudSource) ?? sources[0];
  const available = quality !== "empty" && at !== undefined;
  const time = available ? at % 360 : NaN;
  const age = ageMs === undefined ? undefined : ageMs / 1000;
  const stale = quality === "stale";
  return <Panel variant="strip" title="Attitude" className="deck-dock-panel attitude-panel" bodyClassName="attitude-panel-body"
    tools={<Select label="Attitude source" hideLabel size="sm" placeholder="No sources" disabled={!source}
      options={sources.map(item => ({ value: item.id, label: item.label }))} value={source?.id ?? ""} onChange={onHudSource} />}
    actions={<span className="iu-label attitude-tag">Synthetic</span>}>
    <div className="attitude-face">
      <InstrumentDisplay label="Synthetic attitude" fill pitch={Math.sin(time * 0.08) * 8} roll={Math.cos(time * 0.055) * 18}
        heading={time} noDataText="No data" quality={stale ? "stale" : undefined} staleAge={stale ? formatShortAge(ageMs ?? 0) : undefined}
        signal={{ label: "Signal", value: source?.value ?? NaN, min: 0, max: 120, span: 60, step: 10, unit: "dB", zones: signalZones }} />
    </div>
    <ReadoutGrid label="Attitude telemetry" columns={2}>
      <Readout label="Cadence" value={available ? 1 : null} digits={0} unit="Hz" quality={stale ? "stale" : undefined} age={age} />
      <Readout label="Frame age" value={available ? age : null} digits={1} unit="s" unitLabel="seconds"
        detail={stale ? "Held snapshot" : undefined} />
    </ReadoutGrid>
  </Panel>;
}

function Events() {
  const { events } = useDockPanel();
  return <EventList events={events} docked />;
}

export const dockPanels = { signals: Signals, sources: Sources, hud: Attitude, events: Events };
