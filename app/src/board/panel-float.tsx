import { Eye } from "lucide-react";
import { Button } from "../components/instrument/button";
import "./panel-float.css";

/**
 * The way back from a clean panel. It hangs just under the panel instead of covering it, and shows on hover and
 * keyboard focus. Once the panel is selected, the actions bar offers the same command in its place.
 */
export function ShowControls({ name, onShow }: { name: string; onShow: () => void }) {
  return <div className="panel-float">
    <Button variant="ghost" icon={<Eye />} title="Show controls" aria-label={`Show controls for ${name}`}
      onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onClick={onShow}>Show controls</Button>
  </div>;
}
