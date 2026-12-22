import { CircleHelp, Gauge, List, PanelsTopLeft, Radio } from "lucide-react";

export const views = [
  { id: "dock", label: "Workspace", icon: PanelsTopLeft, heading: "Vic Jam workspace" },
  { id: "overview", label: "Overview", icon: Gauge, heading: "Bridge overview" },
  { id: "sources", label: "Sources", icon: Radio, heading: "Signal sources" },
  { id: "events", label: "Events", icon: List, heading: "Bridge events" },
  { id: "guide", label: "Guide", icon: CircleHelp, heading: "Bridge guide" },
] as const;

export type ViewDefinition = typeof views[number];
export type View = ViewDefinition["id"];
