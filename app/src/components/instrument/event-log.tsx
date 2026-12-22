"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Annunciator } from "./annunciator";
import { EmptyState } from "./empty-state";
import { resolveTone, type StatusTone, type Tone } from "./status";
import { DataTable, type Column, type Density } from "./table";

export interface LogEntry {
  id: string;
  time: string;
  tone: Tone;
  message: string;
  state?: string;
  source?: string;
}

export interface EventLogProps {
  entries: readonly LogEntry[];
  label?: string;
  empty?: ReactNode;
  loading?: boolean;
  density?: Density;
  announce?: boolean;
}

const levels: Record<StatusTone, { code: string; word: string }> = {
  nominal: { code: "OK", word: "OK" },
  neutral: { code: "INFO", word: "Info" },
  select: { code: "INFO", word: "Info" },
  caution: { code: "CAUT", word: "Caution" },
  warning: { code: "WARN", word: "Warning" },
};

function LevelCell({ entry }: { entry: LogEntry }) {
  const tone = resolveTone(entry.tone);
  const { code, word } = levels[tone];
  const label = entry.state ?? code;
  return <>
    {tone === "warning" ? <Annunciator size="sm" tone="warning" on label={label} aria-hidden="true" />
      : <span className="iu-log-code" title={label} data-tone={tone} aria-hidden="true">
        {tone === "caution" && <i className="iu-log-mark" />}{label}
      </span>}
    <span className="iu-sr">{word}</span>
  </>;
}

const timeColumn: Column<LogEntry> = {
  key: "time", label: "Time", mono: true, className: "iu-log-time", cell: entry => entry.time,
};
const levelColumn: Column<LogEntry> = {
  key: "level", label: "Level", className: "iu-log-level", cell: entry => <LevelCell entry={entry} />,
};
const sourceColumn: Column<LogEntry> = {
  key: "source", label: "Source", mono: true, className: "iu-log-source", cell: entry => entry.source,
};
const messageColumn: Column<LogEntry> = {
  key: "message", label: "Message", className: "iu-log-message", cell: entry => <span title={entry.message}>{entry.message}</span>,
};

function describe(entry: LogEntry) {
  const { word } = levels[resolveTone(entry.tone)];
  return `${word}, ${entry.time}, ${entry.message}`;
}

interface Announcements {
  update: number;
  polite: string;
  alert: string;
}

export function EventLog({
  entries, label = "Events", empty = <EmptyState title="No events" />, loading, density, announce = true,
}: EventLogProps) {
  const seen = useRef<Set<string> | null>(null);
  const [announcements, setAnnouncements] = useState<Announcements>();
  useEffect(() => {
    const knownIds = seen.current;
    if (!knownIds) {
      seen.current = new Set(entries.map(entry => entry.id));
      return;
    }
    const fresh = entries.filter(entry => {
      if (knownIds.has(entry.id)) return false;
      knownIds.add(entry.id);
      return true;
    });
    if (!announce) {
      setAnnouncements(undefined);
      return;
    }
    if (!fresh.length) return;

    const politeEntries = fresh.filter(entry => resolveTone(entry.tone) !== "warning");
    const alert = fresh.filter(entry => resolveTone(entry.tone) === "warning").map(describe).join(". ");
    const polite = fresh.length > 3 ? `${fresh.length} new events` : politeEntries.map(describe).join(". ");
    setAnnouncements(previous => ({ update: (previous?.update ?? 0) + 1, polite, alert }));
  }, [entries, announce]);

  const columns = entries.some(entry => entry.source)
    ? [timeColumn, levelColumn, sourceColumn, messageColumn] : [timeColumn, levelColumn, messageColumn];
  return <>
    <DataTable label={label} rows={entries} columns={columns} rowKey={entry => entry.id}
      className="iu-event-log" hideHeader rowTone={entry => resolveTone(entry.tone) === "warning" ? "warning" : undefined}
      empty={empty} loading={loading} density={density} />
    {announce && <>
      <div className="iu-sr" aria-live="polite" aria-atomic="true">
        {announcements?.polite && <span key={announcements.update}>{announcements.polite}</span>}
      </div>
      <div className="iu-sr" role="alert" aria-atomic="true">
        {announcements?.alert && <span key={announcements.update}>{announcements.alert}</span>}
      </div>
    </>}
  </>;
}
