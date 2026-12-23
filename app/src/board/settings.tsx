import { useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal, flushSync } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { Bot, Cloud, CodeXml, FileText, Frame, Info, Settings, SunMoon, X } from "lucide-react";
import { Button } from "../components/instrument/button";
import { SegmentedControl } from "../components/instrument/controls";
import { Switch, TextInput } from "../components/instrument/fields";
import { AppearanceButton, appearanceOptions, type AppearanceSettings } from "./appearance";
import { codeIndents, setCodeIndent, useCodeIndent, type CodeIndent } from "./code-preference";
import { setYarnPhysics, useYarnPhysics } from "./yarn-preference";
import { setSnap, useSnapOptions } from "./snap-preference";
import { setLabelMode, useLabelMode, type LabelMode } from "./label-preference";
import { setToolPlacement, useToolPlacement, type ToolPlacement } from "./tool-placement";
import type { Board } from "./model";
import { AgentsPane } from "./agents";
import { BuildSection } from "./build-section";
import { DesktopAccountPane } from "./desktop-account";
import "./settings.css";

const themes = appearanceOptions.map(({ value, label, icon: Icon }) => ({
  value,
  label: <><Icon size={16} aria-hidden="true" />{label}</>,
}));
const indents = codeIndents.map(width => ({ value: String(width), label: String(width) }));
const labelModes: { value: LabelMode; label: string }[] = [{ value: "fixed", label: "Fixed" }, { value: "movable", label: "Movable" }];
const toolPlacements: { value: ToolPlacement; label: string }[] =
  [{ value: "near", label: "Near selection" }, { value: "dock", label: "Above tool dock" }];

const allSections = [
  { id: "document", label: "Document", icon: FileText },
  { id: "appearance", label: "Appearance", icon: SunMoon },
  { id: "canvas", label: "Canvas", icon: Frame },
  { id: "code", label: "Code editor", icon: CodeXml },
  { id: "agents", label: "Agents", title: "Agent access", icon: Bot },
  { id: "account", label: "Cloud", title: "Cloud account", icon: Cloud },
  { id: "about", label: "About", title: "About this build", icon: Info },
] as const;
export type SettingsSection = typeof allSections[number]["id"];
// A browser is already signed in to the site it loaded from.
const sections: readonly (typeof allSections[number])[] = isTauri() ? allSections : allSections.filter(item => item.id !== "account");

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

function ChoiceRow({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return <div className="settings-choice">
    <div><span>{label}</span><p>{help}</p></div>
    {children}
  </div>;
}

const deviceNote = <p className="settings-note">Changes apply immediately and stay on this device.</p>;

function AppearancePane({ choice, choose }: AppearanceSettings) {
  return <>
    <ChoiceRow label="Theme" help="System follows your computer. Drawings keep their own colors.">
      <SegmentedControl label="Theme" choices={themes} value={choice} onChange={choose} />
    </ChoiceRow>
    {deviceNote}
  </>;
}

function CanvasPane() {
  const yarn = useYarnPhysics();
  const labelMode = useLabelMode();
  const placement = useToolPlacement();
  return <>
    <SnapSwitches help={`Hold ${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} while dragging to move or resize freely.`} />
    <ChoiceRow label="Selection tools" help="Where the tools for a selected item appear.">
      <SegmentedControl label="Selection tools" choices={toolPlacements} value={placement} onChange={setToolPlacement} />
    </ChoiceRow>
    <ChoiceRow label="New shape labels" help="Movable labels can be dragged away from their shape.">
      <SegmentedControl label="New shape labels" choices={labelModes} value={labelMode} onChange={setLabelMode} />
    </ChoiceRow>
    <Switch className="settings-switch" label="Yarn physics" layout="inline" checked={yarn.physics} onChange={setYarnPhysics}
      help={yarn.reduced && yarn.physics
        ? "Your system asks for reduced motion, so yarn stays still."
        : "Let yarn swing and settle when its pins move."} />
    {deviceNote}
  </>;
}

function CodePane() {
  const indent = useCodeIndent();
  return <>
    <ChoiceRow label="Indent width" help="Spaces for Tab, Shift+Tab and new lines. Tab characters show at this width too.">
      <SegmentedControl label="Indent width" choices={indents} value={`${indent}`}
        onChange={value => setCodeIndent(Number(value) as CodeIndent)} />
    </ChoiceRow>
    <p className="settings-note">Existing source never changes. Code already indented with tabs keeps using tabs.</p>
    {deviceNote}
  </>;
}

export type SettingsControls = { open: (section?: SettingsSection) => void };

interface SettingsProps {
  compact: boolean;
  board: Board;
  /** This drawing is the signed-in cloud copy, not a local draft. */
  cloud: boolean;
  appearance: AppearanceSettings;
  onRename: (title: string) => void;
  controls?: Ref<SettingsControls>;
}

export function BoardSettings({ board, cloud, onRename, compact, appearance, controls }: SettingsProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const id = useId();
  const [section, setSection] = useState<SettingsSection>("document");
  const [draft, setDraft] = useState("");
  const title = draft.trim() || "Untitled";
  const changed = draft !== board.title && title !== board.title;
  const current = sections.find(item => item.id === section)!;

  function show(next: SettingsSection) {
    flushSync(() => setSection(next));
    tabs.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
  }

  function open(next: SettingsSection = "document") {
    setDraft(board.title);
    dialog.current?.showModal();
    show(next);
  }

  useImperativeHandle(controls, () => ({ open }));

  function close() {
    dialog.current?.close();
  }

  // The list is vertical, and a row in a narrow window. Both arrow pairs work in either.
  function navigate(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = sections.indexOf(current);
    let next: number;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = sections.length - 1; break;
      case "ArrowDown": case "ArrowRight": next = (index + 1) % sections.length; break;
      case "ArrowUp": case "ArrowLeft": next = (index + sections.length - 1) % sections.length; break;
      default: return;
    }
    event.preventDefault();
    show(sections[next].id);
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
        <dialog className="board-settings" ref={dialog} aria-labelledby={id + "-title"}
          onClose={() => {
            // Leaving the Cloud pane cancels a sign-in that it started.
            setSection("document");
            // The browser returns focus to the opener. WebKit doesn't focus a clicked button, so nothing may be left.
            if (document.activeElement === document.body) trigger.current?.focus();
          }}
          onKeyDown={(event) => event.stopPropagation()}>
          <h2 id={id + "-title"}>Settings</h2>
          <div ref={tabs} className="settings-tabs" role="tablist" aria-orientation="vertical" aria-labelledby={id + "-title"}
            onKeyDown={navigate}>
            {sections.map(({ id: value, label, icon: Icon }) => (
              <Button key={value} variant="ghost" role="tab" id={`${id}-${value}`} icon={<Icon />}
                aria-selected={section === value} aria-controls={id + "-pane"} tabIndex={section === value ? 0 : -1}
                onClick={() => show(value)}>
                {label}
              </Button>
            ))}
          </div>
          <header>
            <h3>{"title" in current ? current.title : current.label}</h3>
            <Button variant="ghost" iconOnly icon={<X />} aria-label="Close settings" onClick={close} />
          </header>
          <div key={section} className="settings-pane" role="tabpanel" id={id + "-pane"} aria-labelledby={`${id}-${section}`}
            tabIndex={section === "about" ? 0 : undefined}>
            {section === "document" && <>
              <form onSubmit={(event) => {
                event.preventDefault();
                if (changed) onRename(title);
                close();
              }}>
                <TextInput label="Board name" value={draft} onChange={setDraft} placeholder="Untitled"
                  onFocus={(event) => event.currentTarget.select()} />
                <Button variant="primary" type="submit" disabled={!changed}>Rename</Button>
              </form>
              <dl>
                <div><dt>File format</dt><dd>JSON v{board.formatVersion}</dd></div>
                <div><dt>Shapes</dt><dd>{board.nodes.filter(node => !node.labelFor).length}</dd></div>
                <div><dt>Connectors</dt><dd>{board.edges.length}</dd></div>
              </dl>
            </>}
            {section === "appearance" && <AppearancePane {...appearance} />}
            {section === "canvas" && <CanvasPane />}
            {section === "code" && <CodePane />}
            {section === "agents" && <AgentsPane id={board.id} revision={board.revision} cloud={cloud} />}
            {section === "account" && <DesktopAccountPane />}
            {section === "about" && <BuildSection />}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
