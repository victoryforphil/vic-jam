# Compact toolbar

[Issue #55](https://github.com/victoryforphil/vic-jam/issues/55) keeps the file name and drawing tools visible while their options are closed. The board uses `<Editor compact />`. React callers can render `<Editor />` for the full bars. There is no user switch, saved layout preference or change to board files and shared reviews.

## Controls

| Existing control | Where it goes in Compact |
| --- | --- |
| Title, New, Open, Drafts, Save, Share, Settings and Appearance | Click the name to rename; it sizes to its text so the arrow stays beside it. The down arrow opens the [file menu](compact-menu.jpg), as wide as the bar, with the remaining actions, **Ctrl/⌘ O** and **S** hints and appearance choices. On phones the bar, menu, zoom row and dock share the same 8 px edges. [Phone menu](compact-menu-narrow.jpg) |
| Select **V**, Pan **H** | First pair in the bottom dock. Their options fit the diagram or reset to actual size. |
| Box **R**, Ellipse **O**, Decision **D** | Center group. Choose a preset or custom fill and a click size: **S** 112 × 64, **M** 168 × 96 or **L** 224 × 128. A drag sets its own dimensions. These options last for the editing session. |
| Bent **X**, Straight **L** | Third group. Either panel lets you switch route before connecting. |
| Section **Shift + S** | Its own group at the end, so no other tool moves. It has no options: drag around objects or press Enter. Compact fill and size presets do not apply to sections. |
| Shape and connector controls | Select an object for its own formatting, including **Font and size**, color, connection or delete actions. |
| Undo, redo, zoom, fit and help | At the bottom corners. In a narrow window they move above the options while a panel is open. |
| Save state and counts | Save feedback stays on the canvas. Settings shows shape and connector counts. |

Options expand vertically above the tool you press, 8 px clear of the dock, using Instrument UI's `ToolbarPopover side="above" anchor="toolbar"`. Panels fade in without moving and skip the fade under reduced motion. Sizes sit above the fills. On phones and short windows, swatches use two columns. Press the same tool or the close button to dismiss the panel. Arrow keys move among tools. Enter opens the panel at the current choice. Use arrows, Home or End to move between options. Escape closes it and restores focus to the tool. A second Escape returns to Select. A tool shortcut works without opening the panel. The first pointer gesture on the canvas still draws or pans.

In either layout, use **Settings** to name a board. Choose **New** and then **Local drafts** to return to the original board. Its labels and typography come back with it.

## Evidence

The same invented release-review diagram was used throughout. No personal board data or remote sharing was involved.

| Client | Wide, 1440 × 1000 | Narrow, 390 × 740 |
| --- | --- | --- |
| Chrome | [Full](compact-before.jpg) · [Compact](compact-closed.jpg) · [Box options](compact-box.jpg) · [Routes](compact-routes.jpg) · [Connector drag](compact-connector.jpg) | [Dark, Box options](compact-narrow.jpg) · [Keyboard focus](compact-focus.jpg) · [375 × 667](compact-short.jpg) |
| Tauri on Linux | [Dark, Box options](compact-native.jpg) · [File menu](compact-native-menu.jpg) · [Completed connector](compact-native-connected.jpg) | [Light, Box options](compact-native-narrow.jpg) · [File menu](compact-native-menu-narrow.jpg) · [Keyboard focus](compact-native-focus.jpg) |

[Watch the connector flow](compact-flow.gif): choose Bent, drag from Revise to Draft RFC, then release to finish the link.

[Watch the file menu](compact-file-flow.gif): open the down arrow, choose Local drafts, then return to the board with Escape.

Browser evidence comes from Orca's built-in browser with an isolated synthetic profile, not a separate Chrome. Both clients were checked in light and dark at each size. In the packaged Tauri debug executable, choosing a color and Large, clicking once and typing produced a saved 224 × 128 box with the chosen fill and label. The browser regression checks the file menu, tool switching, keyboard focus, placement, typing and reload. It recovers a named, formatted draft in both React variants.

Run `npm run build` then `node test/compact.mjs` in `app` with Chrome installed. Set `CHROME_BIN` for an alternate executable. The test uses a disposable profile and local production preview.

The released Instrument UI `Toolbar`, `ToolbarGroup`, `ToolbarSeparator` and `ToolbarPopover` provide the controls and native popover behavior. The toolbar source and chrome stylesheet were compared byte-for-byte with the output of `node scripts/pull-instrument-ui.mjs https://instrument-ui.victoryforphil.workers.dev`. The board owns placement, tool selection and drawing options.
