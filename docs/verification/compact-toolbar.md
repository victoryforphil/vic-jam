# Compact toolbar

[Issue #55](https://github.com/victoryforphil/vic-jam/issues/55) adds a layout preference for editors. Full remains the default. Select **Compact** next to the title, or the panel icon in a small window. Toggle it again to restore the full layout. The preference lives in `vic-jam:toolbar-layout` in the local profile. The board file and shared review are unaffected.

## Controls

| Existing control | Where it goes in Compact |
| --- | --- |
| Title, New, Open, Drafts, Save, Share, Settings and Appearance | Content-width file strip at top left. Icon buttons have tooltips and accessible names. |
| Select **V**, Pan **H** | First pair in the bottom dock. Their options fit the diagram or reset to actual size. |
| Box **R**, Ellipse **O**, Decision **D** | Center group. Choose a preset or custom fill and a click size: **S** 112 × 64, **M** 168 × 96 or **L** 224 × 128. A drag sets its own dimensions. These options last for the editing session. |
| Bent **X**, Straight **L** | Last pair. Either panel lets you switch route before connecting. |
| Shape and connector controls | Select an object for its own formatting, including **Font and size**, color, connection or delete actions. |
| Undo, redo, zoom, fit and help | At the bottom corners. In a narrow window they move above the options while a panel is open. |
| Save state and counts | Save feedback stays on the canvas. Switch back to Full to see tool and object counts. |

Options expand vertically above the tool you press, 8 px clear of the dock. Sizes sit above the fills. On phones and short windows, swatches use two columns. Press the same tool or the close button to dismiss the panel. Arrow keys move among tools. Enter opens the panel at the current choice. Use arrows, Home or End to move between options. Escape closes it and restores focus to the tool. A second Escape returns to Select. A tool shortcut works without opening the panel. The first pointer gesture on the canvas still draws or pans.

In either layout, use **Settings** to name a board. Choose **New** and then **Local drafts** beside **Open** to return to the original board. Its labels and typography come back with it. The layout stays as you set it.

## Evidence

The same invented release-review diagram was used throughout. No personal board data or remote sharing was involved.

| Client | Wide, 1440 × 1000 | Narrow, 390 × 740 |
| --- | --- | --- |
| Chrome | [Full](compact-before.jpg) · [Compact](compact-closed.jpg) · [Box options](compact-box.jpg) · [Routes](compact-routes.jpg) · [Connector drag](compact-connector.jpg) | [Dark, Box options](compact-narrow.jpg) · [Keyboard focus](compact-focus.jpg) · [375 × 667](compact-short.jpg) |
| Tauri on Linux | [Dark, Box options](compact-native.jpg) · [Completed connector](compact-native-connected.jpg) | [Light, Box options](compact-native-narrow.jpg) · [Keyboard focus](compact-native-focus.jpg) |

[Watch the connector flow](compact-flow.gif): choose Bent, drag from Revise to Draft RFC, then release to finish the link.

Both clients were checked in light and dark at each size. In the packaged Tauri debug executable, choosing a color and Large, clicking once and typing produced a saved 224 × 128 box with the chosen fill and label. The browser regression checks reload, tool switching, keyboard focus, placement, typing and unchanged board data after returning to Full.

Run `npm run build` then `node test/compact.mjs` in `app` with Chrome installed. Set `CHROME_BIN` for an alternate executable. The test uses a disposable profile and local production preview.

The released Instrument UI `Toolbar`, `ToolbarGroup`, `ToolbarSeparator` and `ToolbarPopover` provide the controls and native popover behavior. The toolbar source and chrome stylesheet were compared byte-for-byte with the output of `node scripts/pull-instrument-ui.mjs https://instrument-ui.victoryforphil.workers.dev`. The board owns placement, tool selection and drawing options.
