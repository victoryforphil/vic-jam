# Compact toolbar

[Issue #55](https://github.com/victoryforphil/vic-jam/issues/55) adds a layout preference for editors. Full remains the default. Select **Compact** next to the title, or the panel icon in a small window. Toggle it again to restore the full layout. The preference lives in `vic-jam:toolbar-layout` in the local profile. The board file and shared review are unaffected.

## Controls

| Existing control | Where it goes in Compact |
| --- | --- |
| Title, New, Open, Save, Share and appearance | Content-width file strip at top left. Icon buttons have tooltips and accessible names. |
| Select **V**, Pan **H** | First pair in the bottom dock. Their options fit the diagram or reset to actual size. |
| Box **R**, Ellipse **O**, Decision **D** | Center group. Choose a preset or custom fill and a click size. A drag sets its own dimensions. These options last for the editing session. |
| Bent **X**, Straight **L** | Last pair. Either panel lets you switch route before connecting. |
| Shape and connector controls | Select an object for its own formatting, color, connection or delete actions. There was no permanent inspector to relocate. |
| Undo, redo, zoom, fit and help | At the bottom corners. In a narrow window they move above the options while a panel is open. |
| Save state and counts | Save feedback stays on the canvas. Switch back to Full to see tool and object counts. |

Tool activation and panel visibility are independent. Arrow keys move among tools. Enter opens a panel and Tab reaches the controls within it. Escape closes it and restores focus to the trigger. A second Escape returns to Select. A tool shortcut works without opening a panel. The first pointer gesture on the canvas still draws or pans.

## Evidence

The same invented release-review diagram was used throughout. No personal board data or remote sharing was involved.

| Client | Wide, 1440 × 1000 | Narrow, 390 × 740 |
| --- | --- | --- |
| Chrome | [Before](compact-before.jpg) · [Compact](compact-closed.jpg) · [Box options](compact-box.jpg) | [Dark, Box options](compact-narrow.jpg) |
| Tauri on Linux | [Dark, Box options](compact-native.jpg) | [Light, Box options](compact-native-narrow.jpg) |

Both clients were checked in light and dark at each size. In the packaged Tauri debug executable, choosing a color and Large, clicking once and typing produced a saved 224 × 128 box with the chosen fill and label. The browser regression checks reload, tool switching, keyboard focus, placement, typing and unchanged board data after returning to Full.

Run `npm run build` then `node test/compact.mjs` in `app` with Chrome installed. Set `CHROME_BIN` for an alternate executable. The test uses a disposable profile and local production preview.

The released Instrument UI `Toolbar`, `ToolbarGroup`, `ToolbarSeparator` and `ToolbarPopover` provide the controls and native popover behavior. The toolbar source and chrome stylesheet were compared byte-for-byte with the output of `node scripts/pull-instrument-ui.mjs https://instrument-ui.victoryforphil.workers.dev`. The board owns placement, tool selection and drawing options.
