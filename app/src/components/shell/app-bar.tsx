import { useId, useRef, useState } from "react";
import { Activity, Menu, Moon, Pause, Play, RotateCw, Settings, Sun } from "lucide-react";
import type { LinkState, Quality } from "../../shell-state";
import { Annunciator } from "../instrument/annunciator";
import { Button } from "../instrument/button";
import { Clock } from "../instrument/clock";
import { SegmentedControl } from "../instrument/controls";
import { Select } from "../instrument/fields";
import { Panel } from "../instrument/panel";
import { Toolbar, ToolbarSeparator } from "../instrument/toolbar";
import { densityOptions, typefaceOptions, type ChangePreference, type Preferences } from "./preferences";
import { ViewMenu, type ViewActions } from "./view-menu";

interface AppBarProps extends ViewActions {
  link: LinkState;
  quality: Quality;
  now: number;
  preferences: Preferences;
  onPreference: ChangePreference;
  narrow: boolean;
}

export function AppBar({ views, view, onView, link, quality, now, paused, canPause, onPause, onRefresh,
  preferences, onPreference, narrow }: AppBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuKey = useRef<HTMLButtonElement>(null);
  const settingsKey = useRef<HTMLButtonElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const menuId = useId();
  const settingsId = useId();
  const night = preferences.theme === "dark";

  function closeMenu(restoreFocus: boolean) {
    setMenuOpen(false);
    if (restoreFocus) menuKey.current?.focus();
  }

  return <>
    <header className="deck-appbar" data-iu-theme="dark" data-tauri-drag-region="deep">
      {narrow && <div className="deck-menu-anchor" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeMenu(false);
      }}>
        <Button ref={menuKey} size="sm" variant="ghost" iconOnly icon={<Menu />} aria-label="Views and actions"
          aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen(open => !open)}
          onKeyDown={event => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            setMenuOpen(true);
          }}/>
        {menuOpen && <ViewMenu id={menuId} views={views} view={view} onView={onView} paused={paused}
          canPause={canPause} onPause={onPause} onRefresh={onRefresh} close={closeMenu} />}
      </div>}
      <div className="deck-brand">
        <span className="deck-brand-mark"><Activity size={14} aria-hidden="true" /></span>
        <span className="deck-brand-name">Vic Jam</span>
      </div>
      {!narrow && <nav className="deck-views" aria-label="Views">
        {views.map(({ id, label }) => <Button key={id} size="sm" variant="ghost" pressed={view === id} title={label}
          aria-current={view === id ? "page" : undefined} onClick={() => onView(id)}>{label}</Button>)}
      </nav>}
      <span className="deck-spacer" />
      <div className="deck-anns" role="group" aria-label="Link annunciators">
        <Annunciator label="LINK" size="sm" tone="nominal" on={link === "online" || link === "paused"} />
        {!narrow && <>
          <Annunciator label="HOLD" size="sm" tone="caution" on={paused} />
          <Annunciator label="STALE" size="sm" tone="caution" on={quality === "stale"} />
        </>}
        <Annunciator label="FAULT" size="sm" tone="warning" on={link === "offline"} />
      </div>
      <Toolbar label="Application controls" appearance="strip" className="deck-app-actions">
        <Clock at={new Date(now)} />
        {!narrow && <>
          <ToolbarSeparator/>
          <Button size="sm" variant="ghost" iconOnly icon={paused ? <Play /> : <Pause />}
            aria-label="Pause updates" title="Pause updates" pressed={paused} disabled={!canPause} onClick={onPause} />
          <Button size="sm" variant="ghost" iconOnly icon={<RotateCw />} aria-label="Refresh now" title="Refresh now" onClick={onRefresh} />
        </>}
        <Button size="sm" variant="ghost" iconOnly icon={night ? <Sun /> : <Moon />}
          aria-label="Night theme" title="Night theme" pressed={night} onClick={() => onPreference("theme", night ? "light" : "dark")} />
        <Button size="sm" variant="ghost" iconOnly icon={<Settings />} ref={settingsKey}
          aria-label="Display settings" title="Display settings" aria-haspopup="dialog" onClick={() => {
            settingsKey.current?.focus();
            settings.current?.showModal();
          }} />
      </Toolbar>
    </header>
    <dialog ref={settings} className="deck-settings" aria-labelledby={settingsId} onClose={() => settingsKey.current?.focus()}>
      <Panel title={<span id={settingsId}>Display settings</span>} className="deck-settings-panel" actions={
        <form method="dialog"><Button variant="ghost" size="sm" type="submit">Done</Button></form>
      }>
        <div className="deck-setting">
          <span className="iu-label">Theme</span>
          <SegmentedControl label="Theme" size="sm" value={preferences.theme}
            choices={[{ value: "light", label: "Day" }, { value: "dark", label: "Night" }]}
            onChange={value => onPreference("theme", value)} />
        </div>
        <div className="deck-setting">
          <span className="iu-label">Density</span>
          <SegmentedControl label="Density" size="sm" choices={densityOptions} value={preferences.density}
            onChange={value => onPreference("density", value)} />
        </div>
        <Select label="Typeface" layout="inline" options={typefaceOptions} value={preferences.typeface} size="sm"
          onChange={value => {
            const next = typefaceOptions.find(option => option.value === value);
            if (next) onPreference("typeface", next.value);
          }} />
      </Panel>
    </dialog>
  </>;
}
