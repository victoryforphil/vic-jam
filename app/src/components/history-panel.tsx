import { useMemo, useState } from "react";
import { Activity, Crosshair, ListFilter, RotateCw } from "lucide-react";
import type { Source } from "../bridge";
import { NARROW_QUERY, formatShortAge, type Quality } from "../shell-state";
import { useMediaQuery } from "../use-media-query";
import { Button } from "./instrument/button";
import { SegmentedControl } from "./instrument/controls";
import { EmptyState } from "./instrument/empty-state";
import { Panel } from "./instrument/panel";
import { PlotLegend, SignalPlot } from "./instrument/signal-plot";
import { ToolbarGroup } from "./instrument/toolbar";
import { historyTraces, plotDomain, plotLimits } from "./panel-data";

const choices = [
  { label: "30s", value: "30" },
  { label: "60s", value: "60" },
  { label: "90s", value: "90" },
] as const;
export type WindowLength = typeof choices[number]["value"];

interface HistoryProps {
  sources: readonly Source[];
  hidden: ReadonlySet<string>;
  seconds: WindowLength;
  setSeconds: (value: WindowLength) => void;
  onToggle?: (id: string) => void;
  quality?: Quality;
  ageMs?: number;
  error?: string;
  transport?: string;
  onRefresh?: () => void;
  docked?: boolean;
}

export function HistoryPanel({
  sources, hidden, seconds, setSeconds, onToggle, quality = "live", ageMs,
  error, transport, onRefresh, docked = false,
}: HistoryProps) {
  const narrow = useMediaQuery(NARROW_QUERY);
  const [cursor, setCursor] = useState<number | null>(() => Math.floor(Number(seconds) * 0.7));
  const [cursorEnabled, setCursorEnabled] = useState(true);
  const [showLimits, setShowLimits] = useState(true);
  const duration = Number(seconds);
  const stale = quality === "stale";
  const staleSeconds = stale ? Math.max(1, Math.floor((ageMs ?? 0) / 1000)) : 0;
  const traces = useMemo(() => historyTraces(sources, hidden, duration, staleSeconds), [sources, hidden, duration, staleSeconds]);
  const plotQuality = stale ? "stale" : "live";
  const visibleCursor = cursorEnabled && cursor !== null ? Math.min(cursor, duration) : null;
  const legend = <PlotLegend traces={traces} index={visibleCursor} onTraceToggle={onToggle} quality={plotQuality} />;
  const inStrip = docked && !narrow;
  const buttons = <ToolbarGroup label="Plot display">
    <Button variant="ghost" size="sm" iconOnly icon={<Crosshair />} aria-label="Show plot cursor" title="Show plot cursor"
      pressed={cursorEnabled} disabled={!sources.length} onClick={() => {
        if (!cursorEnabled && cursor === null) setCursor(Math.floor(duration * 0.7));
        setCursorEnabled(!cursorEnabled);
      }} />
    <Button variant="ghost" size="sm" iconOnly icon={<ListFilter />} aria-label="Show plot limits" title="Show plot limits"
      pressed={showLimits} onClick={() => setShowLimits(!showLimits)} />
  </ToolbarGroup>;
  const windows = <SegmentedControl label="Plot time window" size="sm" choices={choices} value={seconds} onChange={value => {
    setSeconds(value);
    setCursor(null);
  }} />;
  const tools = <>{windows}{inStrip && traces.length > 0 && <div className="plot-toolbar-legend">{legend}</div>}</>;
  const action = quality === "empty" && !error && onRefresh && <Button variant="secondary" size="sm" icon={<RotateCw />} onClick={onRefresh}>Refresh now</Button>;
  const detail = quality === "empty"
    ? error ? "Panels fill in when the bridge replies." : transport ? `Waiting for the first snapshot over ${transport}.` : "Waiting for the first snapshot."
    : staleSeconds > duration ? `Last frame ${formatShortAge(ageMs ?? 0)} ago.`
      : sources.length > 0 && traces.every(trace => trace.hidden) ? "Enable a source to see its trace." : "No samples in this snapshot.";
  const title = quality === "empty" ? error ? "No data yet" : "Waiting for data" : "No samples";
  const empty = <EmptyState framed title={title} detail={detail} action={action} />;
  return <Panel className={docked ? "deck-dock-panel history-panel" : "history-panel"}
    bodyClassName="history-panel-body" title={docked ? "Strip chart" : "Signal history"} variant={docked ? "strip" : "header"}
    icon={docked ? undefined : <Activity size={17} />} tools={docked ? tools : undefined} actions={docked ? buttons : windows}>
    <SignalPlot label={`Signal levels over the last ${seconds} seconds`} className="history-plot"
      traces={traces} domain={plotDomain} duration={duration} unit="dB" timeDirection="lookback"
      limits={showLimits ? plotLimits : []} yStep={20} quality={plotQuality}
      staleNote={stale ? `Last frame ${formatShortAge(ageMs ?? 0)} ago` : undefined} empty={empty}
      cursor={visibleCursor} onCursorChange={index => { if (cursorEnabled) setCursor(index); }} legend="none" />
    {!inStrip && traces.length > 0 && legend}
  </Panel>;
}
