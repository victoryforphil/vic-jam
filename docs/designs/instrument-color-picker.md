# Instrument UI color picker

> **Superseded in the app (#181).** Vic Jam now applies color and style as you choose them. The app-owned [inline picker](../../app/src/board/live-controls.tsx) replaced the modal Apply and Cancel flow below in every board control, and the installed Instrument UI files are untouched. The notes below record the kit contract and the original integration. A color field that applies on release, accepts 3 or 6 hex digits and offers an optional eyedropper would let the app drop its copy.

Vic Jam uses the published [Instrument UI fields item](https://instrument-ui.victoryforphil.workers.dev/r/instrument-fields.json) for [#56](https://github.com/victoryforphil/vic-jam/issues/56). Select a shape and open the rainbow swatch to try it. The wide layout places the picker to one side so the canvas can show the draft color. A small window uses the same dialog centered over the board.

![Instrument UI picker beside a selected shape during a live color preview](../verification/color-dialog.png)

[Light canvas](../verification/color-light.png) · [Narrow browser](../verification/color-narrow.png) · [Tauri](../verification/native-fill.png) · [Narrow Tauri](../verification/native-fill-narrow.png)

## Creation defaults and recent colors

Only placement resolves the current Light or Dark appearance into a default fill. A tool override or an inherited fill wins, and custom drawings keep their original artwork. New Dark yarn connectors get a subdued rose thread. Ordinary arrows and unpainted Pen lines still use the board’s neutral wire color on screen and the export’s neutral ink in SVG and PNG. Section fills are authored like shape fills, but the frames stay translucent. Changing appearance does not modify the document; exports use the stored fills and thread color.

The four most recently committed colors are remembered in this browser or WebView profile, not in board JSON. Reusing a color moves it to the front without duplicating its preset. The original palette and Instrument picker stay available. An edit or an explicit tool preset choice can update this list; preview, cancel, selection, automatic defaults and undo do not.

[Dark board with a recent custom fill and preset](../verification/dark-recent-swatches.png)

## Registry verification

On 2026-12-21 the [workspace item](https://instrument-ui.victoryforphil.workers.dev/r/instrument-workspace.json) shipped the shared fields and form styles. The separate fields item also shipped `color-picker.tsx`. We ran both installs in an isolated checkout using the repo’s pinned CLI.

```sh
node scripts/pull-instrument-ui.mjs https://instrument-ui.victoryforphil.workers.dev
(cd app && npm exec --yes --package shadcn@4.23.1 -- shadcn add https://instrument-ui.victoryforphil.workers.dev/r/instrument-fields.json --yes --overwrite)
```

These commands overwrite installed files. Review the diff for unrelated changes to dependencies and other components. The picker, `fields.tsx` and `styles/forms.css` for this integration match their registry contents byte for byte. The same fields catalog also exposed compact Toolbar and ToolbarPopover for [#55](https://github.com/victoryforphil/vic-jam/issues/55), which owns that separate update.

## Contract and feedback for Instrument UI

**Current behavior.** Pass the committed hex value as `value`. A valid `onPreview(hex)` updates only the selected shape’s rendered fill and readable ink. An undefined preview restores the committed fill on invalid input, cancel or close. `onChange(hex)` writes one board edit on Apply or Enter. In the wrapper, keyboard events from the modal stay out of canvas shortcuts. The browser and desktop checks cover undo, cancellation, both appearances and all three sliders. The browser check also saves, reloads and reopens portable JSON.

**Suggested upstream improvement.** A compact swatch trigger would remove app selectors that hide the long label and hex string. Keep its accessible name, show the current fill inside the rainbow ring and preserve focus return. A trigger slot with the button props and ref would also let toolbars choose their own presentation. A placement option that keeps a supplied preview rectangle visible would replace the app’s side selection for wide windows.

**Preserve the preview contract.** Keep draft and commit callbacks separate so a drag never creates intermediate history entries or shared edits. The shipped picker provides visual and exact hex entry without an operating-system color input. If native sampling is added, route its result through the same draft and explicit Apply flow. This integration keeps one picker.
