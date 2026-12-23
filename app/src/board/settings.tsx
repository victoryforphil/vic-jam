import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { FileText, Settings, SlidersHorizontal, X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { Switch, TextInput } from "../components/instrument/fields";
import { AppearanceButton, appearanceOptions, type AppearanceSettings } from "./appearance";
import { setYarnPhysics, useYarnPhysics } from "./yarn-preference";
import { setSnap, useSnapOptions } from "./snap-preference";
import { setLabelMode, useLabelMode, type LabelMode } from "./label-preference";
import type { Board } from "./model";
import { BuildSection } from "./build-section";
import "./settings.css";

const choices = appearanceOptions.map(({ value, label, icon: Icon }) => ({
  value,
  label: <><Icon size={16} aria-hidden="true" />{label}</>,
}));

const labelModes: { value: LabelMode; label: string }[] = [{ value: "fixed", label: "Fixed" }, { value: "movable", label: "Movable" }];

/** Shared by the Settings dialog and the magnet beside the zoom controls. */
export function SnapSwitches({ help, first }: { help?: string; first?: Ref<HTMLInputElement> }) {
  const snap = useSnapOptions();
  return <>
    <Switch ref={first} className="settings-switch" label="Snap to objects" layout="inline" checked={snap.objects}
      onChange={value => setSnap("objects", value)} />
    <Switch className="settings-switch" label="Snap to grid" layout="inline" checked={snap.grid}
      onChange={value => setSnap("grid", value)} help={help} />
  </>;
}

export type SettingsControls = { open: (section?: "build") => void };

interface SettingsProps {
  compact: boolean;
  board: Board;
  appearance: AppearanceSettings;
  onRename: (title: string) => void;
  controls?: Ref<SettingsControls>;
}

export function BoardSettings({ board, onRename, compact, appearance, controls }: SettingsProps) {
  const yarn = useYarnPhysics();
  const labelMode = useLabelMode();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const buildSection = useRef<HTMLElement>(null);
  const heading = useId();
  const [draft, setDraft] = useState("");
  const title = draft.trim() || "Untitled";
  const changed = draft !== board.title && title !== board.title;

  function open(section?: "build") {
    setDraft(board.title);
    dialog.current?.showModal();
    if (section === "build") {
      buildSection.current?.focus({ preventScroll: true });
      buildSection.current?.scrollIntoView({ block: "nearest" });
    }
  }

  useImperativeHandle(controls, () => ({ open }));

  function close() {
    dialog.current?.close();
  }

  return (
    <>
      <Button ref={trigger} role={compact ? "menuitem" : undefined} className="settings-trigger" variant="ghost" title="Settings" aria-label="Settings" aria-haspopup="dialog"
        onClick={() => open()}>
        <Settings aria-hidden="true" /><span>Settings</span>
      </Button>
      {compact ? (
        <div className="file-appearance" role="group" aria-label="Appearance">
          <span>Appearance</span>
          {appearanceOptions.map(({ value, label, icon: Icon }) => (
            <Button key={value} variant="ghost" role="menuitemradio" aria-checked={appearance.choice === value}
              onClick={() => appearance.choose(value)}>
              <Icon /> {label}
            </Button>
          ))}
        </div>
      ) : <AppearanceButton {...appearance} />}
      {createPortal(
        <dialog className="board-settings" ref={dialog} aria-labelledby={heading}
          onClose={() => trigger.current?.focus()} onKeyDown={(event) => event.stopPropagation()}>
          <header>
            <h2 id={heading}>Settings</h2>
            <Button variant="ghost" iconOnly icon={<X />} aria-label="Close settings" onClick={close} />
          </header>
          <section aria-label="Document">
            <h3><FileText size={16} aria-hidden="true" />Document</h3>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (changed) onRename(title);
              close();
            }}>
              <TextInput label="Board name" value={draft} onChange={setDraft} placeholder="Untitled"
                onFocus={(event) => event.currentTarget.select()} />
              <div className="settings-actions">
                <Button variant="ghost" onClick={close}>Cancel</Button>
                <Button variant="primary" type="submit" disabled={!changed}>Rename</Button>
              </div>
            </form>
            <dl>
              <div><dt>File format</dt><dd>JSON v{board.formatVersion}</dd></div>
              <div><dt>Shapes</dt><dd>{board.nodes.filter(node => !node.labelFor).length}</dd></div>
              <div><dt>Connectors</dt><dd>{board.edges.length}</dd></div>
            </dl>
          </section>
          <section aria-label="Preferences">
            <h3><SlidersHorizontal size={16} aria-hidden="true" />Preferences</h3>
            <div className="settings-appearance">
              <span>Appearance</span>
              <SegmentedControl label="Appearance" choices={choices} value={appearance.choice}
                onChange={appearance.choose} />
            </div>
            <div className="settings-appearance">
              <span>New shape labels</span>
              <SegmentedControl label="New shape labels" choices={labelModes} value={labelMode} onChange={setLabelMode} />
            </div>
            <Switch className="settings-yarn" label="Yarn physics" layout="inline" checked={yarn.physics} onChange={setYarnPhysics}
              help={yarn.reduced && yarn.physics
                ? "Your system asks for reduced motion, so yarn stays still."
                : "Let yarn swing and settle when its pins move."} />
            <SnapSwitches help={`Hold ${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} while dragging to move freely.`} />
            <p>Changes apply immediately and stay on this device.</p>
          </section>
          <BuildSection ref={buildSection} />
        </dialog>,
        document.body,
      )}
    </>
  );
}
