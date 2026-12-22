# Instrument UI color picker

Vic Jam uses the published [Instrument UI fields item](https://instrument-ui.victoryforphil.workers.dev/r/instrument-fields.json) for [#56](https://github.com/victoryforphil/vic-jam/issues/56). Select a shape and open the rainbow swatch to try it. The wide layout places the picker to one side so the canvas can show the draft color. A small window uses the same dialog centered over the board.

![Instrument UI picker beside a selected shape during a live color preview](../verification/color-dialog.png)

[Light canvas](../verification/color-light.png) · [Narrow browser](../verification/color-narrow.png) · [Tauri](../verification/native-fill.png) · [Narrow Tauri](../verification/native-fill-narrow.png)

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
