import { PanelTopOpen } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Button } from "../components/instrument/button";
import "./panel-float.css";

/**
 * Controls that hang just under a code panel or table instead of covering it. They show on hover,
 * focus and selection, stay reachable by keyboard while hidden, and always show when selected on touch.
 */
export function PanelFloat({ label, children }: { label: string; children: ReactNode }) {
  return <div className="panel-float" role="group" aria-label={label}><div className="panel-float-bar" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>{children}</div></div>;
}

/** The way back from a clean panel. */
export function ShowControls({ name, onShow }: { name: string; onShow: (event: MouseEvent) => void }) {
  return <PanelFloat label={`${name} controls`}>
    <Button variant="ghost" icon={<PanelTopOpen />} title="Show controls" aria-label="Show controls" className="panel-show"
      onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
      onClick={onShow}>Show controls</Button>
  </PanelFloat>;
}
