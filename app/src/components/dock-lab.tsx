import { useEffect, useState } from "react";
import type { DockviewApi } from "dockview-react";
import { DockWorkspace } from "./instrument/dock-workspace";
import { dockPanels, DockPanelProvider, type DockPanelState } from "./dock-panels";
import { PanelLaunchers } from "./shell/panel-launchers";
import { panels, type PanelId } from "./shell/panels";

const layoutKey = "vic-jam:layout:v3";
type AddOptions = Parameters<DockviewApi["addPanel"]>[0];

function addPanel(api: DockviewApi, id: PanelId, options?: Partial<AddOptions>) {
  const panel = panels[id];
  return api.addPanel({
    ...options,
    id, component: id, title: panel.title, params: { designator: panel.code },
    minimumWidth: panel.minimumWidth, minimumHeight: panel.minimumHeight,
  });
}

function buildLayout(api: DockviewApi) {
  const plot = addPanel(api, "signals");
  const events = addPanel(api, "events", { position: { direction: "below" }, initialHeight: 200 });
  const attitude = addPanel(api, "hud", { position: { referencePanel: plot, direction: "right" }, initialWidth: 350 });
  const sources = addPanel(api, "sources", { position: { direction: "left" }, initialWidth: 270 });
  events.group.api.setSize({ height: 200 });
  attitude.group.api.setSize({ width: 350 });
  sources.group.api.setSize({ width: 270 });
  plot.api.setActive();
}

export function DockLab({ narrow, ...props }: DockPanelState & { narrow: boolean }) {
  const [dock, setDock] = useState<DockviewApi>();
  const [resetVersion, setResetVersion] = useState(0);
  const [layout, setLayout] = useState<{ open: ReadonlySet<string>; active?: string }>();

  useEffect(() => {
    if (!dock) return;
    let active = true;
    const sync = () => {
      if (active) setLayout({ open: new Set(dock.panels.map(panel => panel.id)), active: dock.activePanel?.id });
    };
    const afterMutation = () => queueMicrotask(sync);
    const subscriptions = [
      dock.onDidAddPanel(afterMutation), dock.onDidRemovePanel(afterMutation),
      dock.onDidActivePanelChange(afterMutation), dock.onDidLayoutFromJSON(afterMutation),
    ];
    sync();
    return () => {
      active = false;
      subscriptions.forEach(subscription => subscription.dispose());
    };
  }, [dock]);

  function showPanel(id: PanelId) {
    if (!dock) return;
    const group = dock.activeGroup ?? dock.groups[0];
    const options = group ? { position: { referenceGroup: group, direction: "within" as const } } : undefined;
    (dock.getPanel(id) ?? addPanel(dock, id, options)).api.setActive();
  }

  function reset() {
    try { localStorage.removeItem(layoutKey); } catch { /* The dock can reset without storage. */ }
    setDock(undefined);
    setLayout(undefined);
    setResetVersion(version => version + 1);
  }

  return <DockPanelProvider value={props}>
    <main id="content" className="deck-content" data-view="dock" tabIndex={-1}>
      <h1 className="iu-sr">Vic Jam workspace</h1>
      <PanelLaunchers open={layout?.open} active={layout?.active} narrow={narrow}
        ready={Boolean(layout)} onShow={showPanel} onReset={reset} />
      <div className="deck-dock-frame">
        <DockWorkspace key={resetVersion} label="Dockable signal workspace" components={dockPanels} initialize={buildLayout}
          storageKey={layoutKey} onReady={setDock} emptyState={{ title: "No panels open", actionLabel: "Restore workspace" }} />
      </div>
    </main>
  </DockPanelProvider>;
}
