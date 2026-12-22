import { Eye, EyeOff } from "lucide-react";
import type { Source } from "../bridge";
import { formatShortAge, type Quality } from "../shell-state";
import { Button } from "./instrument/button";
import { EmptyState } from "./instrument/empty-state";
import { formatReadingParts, limitLevel } from "./instrument/format";
import { Status } from "./instrument/status";
import { DataTable, type Column } from "./instrument/table";
import { levelLimits, sourceCode, sourceSlot } from "./panel-data";

export function SourceList({ sources, hidden, onToggle, quality, ageMs, query = "", selected, onSelect }: {
  sources: readonly Source[];
  hidden: ReadonlySet<string>;
  onToggle: (id: string) => void;
  quality: Quality;
  ageMs?: number;
  query?: string;
  selected?: string;
  onSelect?: (id: string) => void;
}) {
  const rows = sources.flatMap((source, index) => matchesSourceQuery(source, index, query)
    ? [{ source, slot: sourceSlot(source, index), code: sourceCode(source, index) }] : []);
  const columns: readonly Column<typeof rows[number]>[] = [
    { key: "source", label: "Source", cell: ({ source, slot, code }) => {
      const stale = quality === "stale" && source.state !== "standby";
      return <div className="source-entry">
        <span className="source-swatch" data-signal={slot} aria-hidden="true" />
        <div className="source-name">
          <strong title={source.label}>{source.label}</strong>
          <div className="source-meta">
            <span className="iu-data">{code}</span>
            <Status tone={stale ? "caution" : source.state === "live" ? "nominal" : "neutral"}>
              {stale ? `Stale ${formatShortAge(ageMs ?? 0)}` : source.state === "live" ? "Live" : "Standby"}
            </Status>
          </div>
        </div>
      </div>;
    } },
    {
      key: "level", label: "Level", unit: "dB", numeric: true, className: "source-level",
      tone: ({ source }) => {
        if (quality !== "live") return;
        const level = limitLevel(source.value, levelLimits);
        return level === "normal" ? undefined : level;
      },
      cell: ({ source }) => <>{formatReadingParts(source.value).value} <span className="source-unit">dB</span></>,
    },
    { key: "visible", label: "Trace", className: "source-toggle-cell", cell: ({ source }) => {
      const visible = !hidden.has(source.id);
      return <Button variant="ghost" size="sm" iconOnly icon={visible ? <Eye /> : <EyeOff />} pressed={visible}
        aria-label={`Plot ${source.label}`} title={`Plot ${source.label}`} onClick={() => onToggle(source.id)} />;
    } },
  ];
  return <DataTable label="Sources" rows={rows} rowKey={({ source }) => source.id} columns={columns}
    className="source-table" hideHeader selectedKey={selected} onRowSelect={onSelect ? id => onSelect(id) : undefined}
    empty={<EmptyState title={quality === "empty" ? "Waiting for sources" : sources.length ? "No matching sources" : "No sources"}
      detail={quality === "empty" ? "Sources appear after the first bridge snapshot." : undefined} />} />;
}

export function matchesSourceQuery(source: Source, index: number, query: string) {
  return `${source.id} ${source.label} ${sourceCode(source, index)}`.toLowerCase().includes(query.trim().toLowerCase());
}
