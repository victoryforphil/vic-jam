---
name: workspace-ui
description: Add or revise the sample dashboard, reuse Instrument UI primitives, or change visual tokens, layout and interaction.
---

# Workspace UI

This app installs the Instrument UI workspace item under `app/src/components/instrument`. Apply shared component and token fixes in Instrument UI, then run `node scripts/pull-instrument-ui.mjs <catalog origin>` here. Commit the installed files byte-for-byte as supplied by the registry. Put workspace behavior in `app/src/components` and app-specific layout in `app/src/styles/`. Reference the kit’s `--iu-*` tokens directly. Use the installed shell components for buttons, notices, the app-bar clock, panel strips, and the status bar.

Set `data-iu-theme`, `data-iu-density`, and `data-iu-typeface` on the document root, with Martian as the default typeface. Keep stable panel IDs and renderers outside reactive component renders. Use the kit DockWorkspace for persistence and responsive grouping. Change the storage key version when panel definitions become incompatible.

Use semantic surface and state tokens, flat backgrounds, a compact spacing rhythm, and mono typography for units and dates. Reserve plot colors for channel identity and use explicit text for live, paused or offline state. Keep focus visible and every control keyboard reachable.

Run `npm --prefix app run build`. Check a wide and a narrow browser viewport. Exercise time windows, source toggles, pause, manual refresh, and automatic recovery after the gateway becomes available. In Dock workspace, close and reopen a panel, drag or resize a group, reload to verify persistence, and reset the layout. Confirm the attitude display and both inset tapes render at their measured size in the browser and a native bundle. Use the native app bar to move the window and exercise a file drop in WKWebView.
