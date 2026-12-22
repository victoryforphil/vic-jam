export const panels = {
  signals: { code: "P1", title: "Strip chart", minimumWidth: 280, minimumHeight: 160 },
  sources: { code: "P2", title: "Sources", minimumWidth: 200, minimumHeight: 120 },
  hud: { code: "P3", title: "Attitude", minimumWidth: 240, minimumHeight: 200 },
  events: { code: "P4", title: "Event log", minimumWidth: 280, minimumHeight: 96 },
} as const;

export type PanelId = keyof typeof panels;
export const panelIds = Object.keys(panels) as PanelId[];
