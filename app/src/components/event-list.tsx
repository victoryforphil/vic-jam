import { useMemo, useState } from "react";
import type { BridgeEvent } from "../use-bridge";
import { FilterInput, SegmentedControl } from "./instrument/controls";
import { EmptyState } from "./instrument/empty-state";
import { EventLog } from "./instrument/event-log";
import { Panel } from "./instrument/panel";

const levels = [{ value: "all", label: "All" }, { value: "warning", label: "Warn" }] as const;

export function EventList({ events, docked = false }: { events: readonly BridgeEvent[]; docked?: boolean }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<"all" | "warning">("all");
  const entries = useMemo(() => events.filter(event => (level === "all" || event.state === "offline")
    && event.message.toLowerCase().includes(query.trim().toLowerCase())).map(event => ({
    id: String(event.id),
    time: new Date(event.at).toISOString().slice(11, 23),
    source: "BRG",
    message: event.message,
    tone: event.state === "connected" ? "nominal" as const : "warning" as const,
  })), [events, level, query]);

  const content = <EventLog label="Bridge events" entries={entries} announce={false}
    empty={<EmptyState title={events.length ? "No matching events" : "No events"} />} />;
  if (!docked) return content;
  return <Panel variant="strip" title="Event log" className="deck-dock-panel" tools={<>
    <SegmentedControl label="Event severity" size="sm" choices={levels} value={level} onChange={setLevel} />
    <FilterInput label="Filter messages" size="sm" value={query} onChange={setQuery} />
  </>} actions={<span className="iu-data event-count">{entries.length} {entries.length === 1 ? "event" : "events"}</span>}>
    {content}
  </Panel>;
}
