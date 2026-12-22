"use client";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import {
  DockviewReact, type DockviewApi, type DockviewGroupPanel, type DockviewReadyEvent, type DockviewTheme,
  type IDockviewHeaderActionsProps, type IDockviewPanel, type IDockviewPanelHeaderProps, type IDockviewReactProps,
  type SerializedDockview,
} from "dockview-react";
import { Button } from "./button";

export interface DockPanelParams {
  /** One to four characters, displayed before the tab title. */
  designator?: string;
  /** Defaults to true. False disables tab close shortcuts and controls. */
  closable?: boolean;
}

export interface DockGroupActionsContext {
  api: DockviewApi;
  group: DockviewGroupPanel;
  activePanel: IDockviewPanel | undefined;
  isActive: boolean;
  compact: boolean;
}

export interface DockEmptyState {
  title?: string;
  detail?: string;
  actionLabel?: string;
}

export interface DockWorkspaceProps {
  label: string;
  components: IDockviewReactProps["components"];
  initialize: (api: DockviewApi) => void;
  /** Use a versioned key per layout. Omit for a temporary workspace. */
  storageKey?: string;
  onReady?: (api: DockviewApi) => void;
  groupActions?: (context: DockGroupActionsContext) => ReactNode;
  maximizable?: boolean;
  emptyState?: DockEmptyState;
  /** Width in pixels at which the dock collapses its groups. Set to 0 to disable. */
  compactAt?: number;
  className?: string;
}

const dockTheme: DockviewTheme = {
  name: "instrument-ui",
  className: "iu-dock-theme",
  gap: 0,
  dndOverlayMounting: "relative",
  dndPanelOverlay: "group",
  dndTabIndicator: "line",
  tabGroupIndicator: "none",
};

const DockChrome = createContext<{
  groupActions: DockWorkspaceProps["groupActions"];
  maximizable: boolean;
  emptyState: DockEmptyState | undefined;
  compact: boolean;
  reset: () => void;
} | null>(null);

function DockTab({ api, params }: IDockviewPanelHeaderProps<DockPanelParams>) {
  const element = useRef<HTMLSpanElement>(null);
  const tabId = useId();
  const subscribeTitle = useCallback((notify: () => void) => {
    const subscription = api.onDidTitleChange(notify);
    return () => subscription.dispose();
  }, [api]);
  const title = useSyncExternalStore(subscribeTitle, () => api.title ?? api.id);
  const closable = params?.closable !== false;
  const compact = useContext(DockChrome)?.compact ?? false;

  useLayoutEffect(() => {
    const labelIds = params?.designator ? `${tabId}-chip ${tabId}` : tabId;
    let labelledTab: Element | null | undefined;
    let connected = true;
    const clearLabel = () => {
      if (labelledTab?.getAttribute("aria-labelledby") === labelIds) labelledTab.removeAttribute("aria-labelledby");
    };
    const labelTab = () => {
      if (!connected) return;
      const nextTab = element.current?.closest(".dv-tab");
      if (nextTab !== labelledTab) clearLabel();
      labelledTab = nextTab;
      labelledTab?.setAttribute("aria-labelledby", labelIds);
    };
    labelTab();
    const moving = api.onDidGroupChange(() => queueMicrotask(labelTab));
    return () => {
      connected = false;
      moving.dispose();
      clearLabel();
    };
  }, [api, params?.designator, tabId]);

  useEffect(() => {
    if (!compact) return;
    const reveal = () => element.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (api.isActive) reveal();
    const subscription = api.onDidActiveChange(({ isActive }) => { if (isActive) reveal(); });
    return () => subscription.dispose();
  }, [api, compact]);

  return (
    <span
      ref={element}
      className="iu-dock-tab"
      title={title}
      data-closable={closable}
      onAuxClick={event => {
        if (event.button === 1 && closable) {
          event.preventDefault();
          event.stopPropagation();
          api.close();
        }
      }}
    >
      {params?.designator && <span className="iu-dock-chip iu-data" id={`${tabId}-chip`}>{params.designator}</span>}
      <span className="iu-dock-tab-label iu-label" id={tabId}>{title}</span>
      {closable && (
        <button
          className="iu-dock-tab-close"
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
          onClick={event => { event.stopPropagation(); api.close(); }}
        >
          <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M2 2l6 6M8 2L2 8" />
          </svg>
        </button>
      )}
    </span>
  );
}

function DockGroupActions({ containerApi: api, group, activePanel, isGroupActive }: IDockviewHeaderActionsProps) {
  const chrome = useContext(DockChrome);
  const subscribe = useCallback((notify: () => void) => {
    const subscriptions = [api.onDidAddGroup(notify), api.onDidRemoveGroup(notify), api.onDidMaximizedGroupChange(notify)];
    return () => subscriptions.forEach(subscription => subscription.dispose());
  }, [api]);
  const maximize = useSyncExternalStore(subscribe, () => {
    if (group.api.isMaximized()) return "maximized";
    return api.groups.length > 1 ? "available" : "unavailable";
  });
  if (!chrome) return null;
  const { compact, groupActions, maximizable } = chrome;
  const showMaximize = maximizable && !compact && maximize !== "unavailable";
  const customActions = groupActions?.({ api, group, activePanel, isActive: isGroupActive, compact });
  if (customActions == null && !showMaximize) return null;
  const maximized = maximize === "maximized";
  return (
    <div className="iu-dock-actions">
      {customActions}
      {showMaximize && (
        <Button
          className="iu-dock-maximize"
          variant="ghost"
          aria-label={maximized ? "Restore group" : "Maximize group"}
          aria-pressed={maximized}
          onClick={() => maximized ? api.exitMaximizedGroup() : group.api.maximize()}
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
            <path d={maximized ? "M6 2v4H2m8-4v4h4M2 10h4v4m4 0v-4h4" : "M2 6V2h4m4 0h4v4M2 10v4h4m4 0h4v-4"} />
          </svg>
        </Button>
      )}
    </div>
  );
}

function DockEmpty() {
  const chrome = useContext(DockChrome);
  return (
    <div className="iu-dock-empty">
      <span className="iu-dock-empty-title iu-label">{chrome?.emptyState?.title ?? "No panels open"}</span>
      <p>{chrome?.emptyState?.detail ?? "Open a panel from the toolbar, or restore the starting layout."}</p>
      <Button onClick={chrome?.reset}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9L2.5 6M2.5 2.5V6H6" />
        </svg>
        {chrome?.emptyState?.actionLabel ?? "Reset layout"}
      </Button>
    </div>
  );
}

interface DockLayoutState {
  wide: SerializedDockview | null;
  compactGroup: DockviewGroupPanel | undefined;
  applying: boolean;
  lastSaved: string | null;
}

function writeLayout(key: string | undefined, api: DockviewApi, state: DockLayoutState) {
  if (!key || state.wide || state.applying) return;
  try {
    const next = JSON.stringify(api.toJSON());
    if (next === state.lastSaved) return;
    localStorage.setItem(key, next);
    state.lastSaved = next;
  } catch { /* The workspace remains usable with storage disabled or full. */ }
}

function mergeGroups(api: DockviewApi, state: DockLayoutState) {
  const active = api.activePanel;
  const target = state.compactGroup && api.groups.includes(state.compactGroup)
    ? state.compactGroup
    : api.activeGroup ?? api.groups[0];
  state.compactGroup = target;
  if (!target) return;
  for (const group of api.groups) {
    if (group === target) continue;
    for (const panel of [...group.panels]) {
      panel.api.moveTo({ group: target, position: "center" });
    }
  }
  active?.api.setActive();
}

function restoreWideLayout(api: DockviewApi, snapshot: SerializedDockview) {
  const open = new Map(api.panels.map(panel => [panel.id, {
    component: panel.api.component, title: panel.title, params: panel.params,
  }]));
  const activeId = api.activePanel?.id;
  api.fromJSON(snapshot);
  for (const restored of api.panels) {
    if (!open.has(restored.id)) restored.api.close();
  }
  for (const [id, panel] of open) {
    const restored = api.getPanel(id);
    if (restored && restored.api.component === panel.component) {
      if (panel.title !== restored.title) restored.api.setTitle(panel.title ?? id);
      if (panel.params && panel.params !== restored.params) restored.api.updateParameters(panel.params);
      continue;
    }
    restored?.api.close();
    const activeGroup = api.activeGroup;
    api.addPanel({
      id, ...panel,
      position: activeGroup ? { referenceGroup: activeGroup } : undefined,
    });
  }
  if (activeId) api.getPanel(activeId)?.api.setActive();
}

function handleDockKeys(event: KeyboardEvent<HTMLElement>, api: DockviewApi | null) {
  if (!(event.target instanceof Element) || event.target.closest(".iu-dock") !== event.currentTarget) return;
  if ((event.key === "Delete" || event.key === "Backspace") && event.target.matches(".dv-tab") &&
    event.target.querySelector('[data-closable="false"]')) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const group = api?.activeGroup;
  if (!api || !group || event.defaultPrevented || event.altKey || event.metaKey) return;

  const focusTab = (panel: IDockviewPanel | undefined) => {
    if (!panel) return;
    const tabs = event.currentTarget.querySelectorAll<HTMLElement>(".dv-tab[data-tab-panel-id]");
    const tab = Array.from(tabs).find(element => element.dataset.tabPanelId === panel.id);
    tab?.focus({ preventScroll: true });
  };
  if (event.key === "F6" && !event.ctrlKey) {
    const groups = api.groups.filter(candidate => candidate.size > 0);
    const index = groups.indexOf(group);
    const step = event.shiftKey ? -1 : 1;
    const next = groups[(index + step + groups.length) % groups.length];
    if (!next) return;
    if (api.hasMaximizedGroup() && !next.api.isMaximized()) api.exitMaximizedGroup();
    next.activePanel?.api.setActive();
    focusTab(next.activePanel);
  } else if (event.ctrlKey && !event.shiftKey && (event.key === "[" || event.key === "]")) {
    const panels = group.panels;
    const index = group.activePanel ? panels.indexOf(group.activePanel) : 0;
    const step = event.key === "]" ? 1 : -1;
    panels[(index + step + panels.length) % panels.length]?.api.setActive();
  } else if (event.ctrlKey && event.shiftKey && (event.code === "Backslash" || event.key === "|" || event.key === "\\")) {
    focusTab(group.activePanel);
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

export function DockWorkspace({
  label, components, initialize, storageKey, onReady, groupActions, maximizable = true, emptyState, compactAt = 720, className,
}: DockWorkspaceProps) {
  const section = useRef<HTMLElement>(null);
  const layout = useRef<DockLayoutState>({ wide: null, compactGroup: undefined, applying: false, lastSaved: null });
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [compact, setCompact] = useState(false);

  const ready = useCallback(({ api }: DockviewReadyEvent) => {
    const state: DockLayoutState = { wide: null, compactGroup: undefined, applying: false, lastSaved: null };
    layout.current = state;
    let restored = false;
    if (storageKey) {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const candidate: SerializedDockview = JSON.parse(saved);
          if (Object.values(candidate.panels).every(panel => panel != null && typeof panel.contentComponent === "string" && Object.hasOwn(components, panel.contentComponent))) {
            api.fromJSON(candidate);
            state.lastSaved = saved;
            restored = true;
          }
        }
      } catch { api.clear(); }
    }
    if (!restored) {
      initialize(api);
      writeLayout(storageKey, api, state);
    }
    setApi(api);
    setCompact(false);
    onReady?.(api);
  }, [components, initialize, onReady, storageKey]);

  useLayoutEffect(() => {
    const host = section.current;
    if (!host || !api) return;
    const state = layout.current;
    let connected = true;

    const applyWidth = (width: number) => {
      if (width === 0) return;
      if (!state.wide && compactAt > 0 && width <= compactAt) {
        state.wide = api.toJSON();
        state.compactGroup = api.activeGroup ?? api.groups[0];
        if (api.hasMaximizedGroup()) api.exitMaximizedGroup();
        mergeGroups(api, state);
        setCompact(true);
      } else if (state.wide && (compactAt <= 0 || width >= compactAt + 32)) {
        const snapshot = state.wide;
        state.applying = true;
        try { restoreWideLayout(api, snapshot); }
        finally { state.applying = false; }
        state.wide = null;
        state.compactGroup = undefined;
        setCompact(false);
        writeLayout(storageKey, api, state);
      }
    };

    const persistWide = () => {
      if (compactAt <= 0 || host.clientWidth > compactAt) writeLayout(storageKey, api, state);
    };
    const persistence = api.onDidLayoutChange(persistWide);
    const groups = api.onDidAddGroup(() => {
      if (state.wide && !state.applying) {
        queueMicrotask(() => {
          if (connected && state.wide && !state.applying) mergeGroups(api, state);
        });
      }
    });
    const resize = new ResizeObserver(entries => applyWidth(entries[0].contentRect.width));
    resize.observe(host);
    applyWidth(host.clientWidth);
    // onReady can change the layout before the persistence listener is attached.
    persistWide();
    return () => {
      connected = false;
      resize.disconnect();
      persistence.dispose();
      groups.dispose();
    };
  }, [api, compactAt, storageKey]);

  const reset = () => {
    if (!api) return;
    const state = layout.current;
    api.clear();
    initialize(api);
    if (state.wide) {
      state.wide = api.toJSON();
      state.compactGroup = api.activeGroup ?? api.groups[0];
      mergeGroups(api, state);
    }
  };

  return (
    <section
      ref={section}
      className={className ? `iu-dock ${className}` : "iu-dock"}
      aria-label={label}
      data-compact={compact}
      onKeyDownCapture={event => handleDockKeys(event, api)}
    >
      <DockChrome.Provider value={{ groupActions, maximizable, emptyState, compact, reset }}>
        <DockviewReact
          components={components}
          onReady={ready}
          theme={dockTheme}
          defaultTabComponent={DockTab}
          rightHeaderActionsComponent={DockGroupActions}
          watermarkComponent={DockEmpty}
          noPanelsOverlay="watermark"
          announcements
          disableDnd={compact}
          disableTabsOverflowList={compact}
        />
      </DockChrome.Provider>
    </section>
  );
}
