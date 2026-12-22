import { LayoutPanelLeft } from "lucide-react";
import { Button } from "../instrument/button";
import { Toolbar } from "../instrument/toolbar";
import { panelIds, panels, type PanelId } from "./panels";

export function PanelLaunchers({ open, active, ready, onShow, onReset, narrow }: {
  open?: ReadonlySet<string>;
  active?: string;
  ready: boolean;
  onShow: (id: PanelId) => void;
  onReset: () => void;
  narrow: boolean;
}) {
  return <Toolbar label="Panels" className="deck-toolstrip" end={
    narrow ? <Button size="sm" variant="ghost" disabled={!ready} icon={<LayoutPanelLeft />}
      iconOnly aria-label="Reset layout" title="Reset layout" onClick={onReset} />
      : <Button size="sm" variant="ghost" disabled={!ready} icon={<LayoutPanelLeft />} onClick={onReset}>Reset layout</Button>
  }>
    {panelIds.map(id => {
      const { title, code } = panels[id];
      const isOpen = open?.has(id) ?? false;
      return <Button key={id} className="deck-launch" size="sm" variant="ghost" disabled={!ready}
        data-active={id === active} pressed={isOpen} title={title} onClick={() => onShow(id)}
        aria-label={`${title}, ${isOpen ? "open" : "closed"}`}>
        <span className="deck-launch-chip iu-data" aria-hidden="true">{code}</span>
        {!narrow && <span className="iu-label">{title}</span>}
        <span className="deck-launch-dot" aria-hidden="true" />
      </Button>;
    })}
  </Toolbar>;
}
