# Fast label editing

[Issue #5](https://github.com/victoryforphil/vic-jam/issues/5) covers creating and editing labels on the board. On the original build, pressing Enter with a shape selected opened the editor and replaced its highlighted text with a newline. This reproduced in Chrome and Linux Tauri. The opening key is now consumed before the browser can insert text.

## Browser regression

Run `npm --prefix app ci`, `npm --prefix app run build`, then `npm --prefix app run test:labels`. The test launches a separate headless Chrome profile against the local build. It uses installed Google Chrome by default. Set `CHROME_BIN` to a compatible Chromium executable to override it.

## Repeat on the desktop

Use a new test board in an isolated profile. Keep personal boards out of the test.

1. At 100%, press R, click the canvas and type **Request** immediately. Press Ctrl or ⌘ + Enter, type **Validate**, repeat for **Route**, then press Enter.
2. Drag a box with R, type **Worker**, and press Enter. Choose Box from the toolbar, click, type **Store** and press Enter. Check all five labels. No extra click should be needed before typing.
3. Press Enter again. Verify the full original label is selected. Move the caret to the end and append text. Commit, undo, redo and undo again. Double-click a label, type `rhvodxl` and press Escape. Check the original label and selection. Use Shift+Enter for a second line and Enter to commit.
4. Connect the last two boxes from their neighbors. Zoom out once to 80%. Repeat with five new labels. Cancel editing on one extra empty box and reselect it. Confirm typing works, then undo the test edits and restart.

On 2026-12-21 Chrome and the packaged Linux Tauri WebView each preserved the ten labels and eight links after reload or restart. The native check used keyboard and pointer input on an isolated virtual display, with the saved document compared across restart. A separate 390 px browser check covered multiline editing. The browser regression simulates composition events and the WebKit 229 key. No physical IME or macOS interaction was exercised.

![Chrome with the original label selected for editing](labels-chrome.jpg)
![Tauri with five labeled boxes per row and eight links](labels-tauri.jpg)
