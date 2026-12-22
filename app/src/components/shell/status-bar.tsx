import { formatAge, type LinkState } from "../../shell-state";
import { Status } from "../instrument/status";
import { StatusBar, StatusBarSegment } from "../instrument/status-bar";

const states = {
  online: { label: "Bridge online", tone: "nominal" },
  paused: { label: "Updates paused", tone: "caution" },
  offline: { label: "Bridge offline", tone: "warning" },
  connecting: { label: "Connecting", tone: "neutral" },
} as const;

export function ShellStatusBar({ link, transport, live, total, ageMs }: {
  link: LinkState;
  transport: string;
  live: number;
  total: number;
  ageMs?: number;
}) {
  const { label, tone } = states[link];
  return <StatusBar className="deck-statusbar" end={<StatusBarSegment hideBelow={720}>Vic Jam 0.1.0</StatusBarSegment>}>
    <StatusBarSegment><Status tone={tone}>{label}</Status></StatusBarSegment>
    <StatusBarSegment hideBelow={720}>{transport}</StatusBarSegment>
    <StatusBarSegment label="Src" numeric>{live}/{total}</StatusBarSegment>
    <StatusBarSegment label="Rate" numeric hideBelow={720}>{link === "online" || link === "connecting" ? "1 Hz" : "0 Hz"}</StatusBarSegment>
    <StatusBarSegment label="Age" numeric>{formatAge(ageMs)}</StatusBarSegment>
  </StatusBar>;
}
