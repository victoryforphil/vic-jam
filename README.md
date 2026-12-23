# Vic Jam

Personal drawing / story boarding tool for planning and reviewing visual requests for comments (RFCs).

Press **B**, choose **Sheet** in the toolbar or Create menu, or use the command palette to place a [sheet](docs/verification/table-view-dark.png) (**Enter** places it at the center of the view, ready to type). It is separate from the tables in section notes. Click a sheet to select it and again to pick a cell. Arrows move, **Enter**/**F2** or typing edits, **Tab**/**Enter** save and move, **Alt + Enter** adds a line in a cell, **Esc** cancels the edit and then leaves the sheet. Paste spreadsheet cells with **Ctrl/⌘ + V** to fill from the active cell and grow the sheet; **Ctrl/⌘ + C** copies the selected cells back as spreadsheet text. The panel's Row and Col buttons insert and delete rows and columns, and the header button toggles a pinned header row. Sheets have no formulas; every cell is plain text. See [Tables](docs/designs/board-format.md#tables) for limits and exports.

Choose **Table** in the bar of a selected sheet to show the same cells as a document table that wraps and fits its text. **Sheet** switches back and restores the old size. You can also place a **Table** directly from the Create menu or the command palette. The style menu offers four [looks](docs/verification/table-styles-dark.png) (Grid, Rows, Minimal, Banded), a header row, spacing and column alignment. Drag any corner to change the width; the height follows the text.

Drag a sheet or table that is not selected from anywhere on it to move it. Once it is selected, dragging the cells selects a range. To move it then, drag the [grip](docs/verification/table-move.png) above its top left corner or the margin around it. This also works with hidden controls and while you edit a cell.

Choose **Hide controls** on a selected code panel, sheet or table to show only its content. The board remembers this, also in a shared link. Hover over the item, focus it or select it to find **Show controls**. The arrows in the title bar collapse a code panel or sheet to that bar, and they expand it again.

Press **T** for standalone text, then click to type or drag to set a wrapping width. You can also choose **Text** in Create, or press **T**, **Enter** for keyboard placement. **Enter** adds a line, **Ctrl/⌘ + Enter** finishes, and **Esc** discards the edit. Empty placements leave nothing behind. Text boxes start with no background or frame, and share the rich formatting tools used by shape labels.

Press **R**, click and type. For keyboard-only placement, press **R**, **O** or **D**, then **Enter** to place a shape at the center of the view. Use **Ctrl/⌘ + Enter** to add a connected shape and keep typing. Click a **+** to extend in that direction, or drag it to an existing shape or open space. **Esc** during the new label cancels that step. After **Enter**, one undo removes the [label, shape and connector](docs/verification/rapid-chain.gif) together. Double-click a connector to label it. **Shift + 1** fits the diagram; **Shift + 2** fits the selected shape.

With the canvas focused, press **?** for [keyboard shortcuts](docs/verification/shortcuts.png), or use the question mark beside Zoom. **Esc** closes the reference and returns focus to its opener. [Narrow layout](docs/verification/shortcuts-narrow.png)

Press **Shift + S** or choose **Section**, drag around objects (or press **Enter** to place at center) and type a name. Draw inside a section to [nest it](docs/verification/sections.png). Drag the title to move its contents or drop it inside another section. Click empty space inside a section or near its border to select it, then drag any corner without moving or scaling its contents. Double-click the title to select its full text and rename. **Tab** selects objects, **Enter** renames, **Shift + 2** [fits the selected section](docs/verification/section-fit.png) and **Delete** removes the frame but keeps its contents. The section menu offers [**Delete Section Only** or **Delete Section + Content**](docs/verification/section-delete.gif). The latter also removes nested objects and connected arrows. The count shows how many objects are inside. Undo restores them together. Right-click the title and choose **Export graph JSON** to [read the section’s nodes, connections and external IDs](docs/designs/graph-export.md) without rendering the board.

Right-click a section title and choose [**Copy as PNG**](docs/verification/section-png-menu.png) or **Save as PNG**. The [preview](docs/verification/section-export-preview.png) starts at the section frame with its title, no padding and only internal arrows. Choose white or transparent, enter padding in pixels and select 1×, 2× or 3×. Confirm to [paste into another app](docs/verification/section-png.gif) or save. If clipboard access is blocked, **Save as PNG** keeps the same settings.

For a vector copy, choose **Save as SVG**. The same crop, padding and background controls apply. The file includes nested sections, editable text, internal arrows and embedded PNGs. Crossing arrows stay out. Images must be available in this profile. Web addresses in labels become `[link]`; viewers use local fallback fonts when the original fonts are missing. Library shapes are drawn into the file, and an unknown symbol becomes a dashed box with its label or ID.

Click a section title or its **Notes** action to [write notes](docs/verification/blocknote-live.png) beside the diagram, or press **N** to start typing. **Add note** appears when you hover, focus or select an empty section; sections with notes keep the action visible. Use the pinned formatting toolbar or type **/** on an empty block for insert options. **Alt + F10** moves focus to the toolbar, where the arrow keys move between controls. Use **Table** in the formatting bar to insert a table or edit the active table’s rows and columns. Hover over a table or tap a cell to reveal its **Delete table** button at the top right. The button also appears on keyboard focus. Use **Table**, either table handle, right-click empty space in a cell, or press **Shift + F10** from a cell to find **Select table** and **Delete table**. Right-click text (or hold **Shift** while right-clicking a cell) for the browser’s text menu. At a table boundary, the first **Backspace** or **Delete** selects the table; a separate press removes it. **Esc** cancels the selection.

**</>** (or **Ctrl/⌘ + Shift + M**) switches to [editable Markdown source](docs/verification/blocknote-source.png). **Copy** copies the exact Markdown. Opening either view never rewrites it. After block edits, Markdown spelling may change (for example, a bullet marker may change from `-` to `*`). Use source for Markdown that Blocks cannot preserve, including embedded HTML and image references. **Esc** returns from source to live notes, or closes live notes and returns to the canvas. Canvas undo never changes notes. Review links include notes in both views, read-only.

Press **Shift + N** or choose **Floating note** to put a [note anywhere on the board](docs/verification/floating-notes.png). It opens in the same notes sidebar. Select the note and choose **Icon**, **Title** (its first line) or **Document**. A document resizes from its corners and scrolls. All three show the same text. Choose **Pin to…** and click an item to make the note move with it, or **Unpin** to release it. If you delete the item, the note stays. Connectors attach to notes like any other shape. On a local drawing, right-click a note and choose **Copy note review link** to share a link that opens on it.

Paste a Notion page URL to add a resizable card, or choose **Link Notion page** in a section’s Notes. Readers connect their own Notion accounts on a configured host. Notion stays read-only in Vic Jam, and linked content stays out of board files and exports. **Unlink** restores any private draft to its owner on the original device without sending it to the board. See [Notion setup and privacy](docs/designs/notion.md).

Choose [**Export ZIP**](docs/verification/section-markdown/sidebar.png) in the notes sidebar to download the section PNG and a [Markdown file](docs/verification/section-markdown/validation.md) that shows the diagram first, followed by your notes. Extract into a new folder and keep the two files together when moving them into a repository. The ZIP works without hosting or clipboard permissions. If the notes reference an unavailable image, an unbundled file, or a private review link, export stops without changing your notes.

Press **X** for a bent connector or **L** for a straight one. Drag between shapes, then select the line and [drag either endpoint ring](docs/verification/connector-reconnect.gif) to a highlighted shape. **Esc** cancels a reconnect. A canvas end can also be repositioned on blank canvas; an end attached to an object needs a target. Tools for selected shapes, text, images and link cards sit just above the selection and follow pan and zoom. Without room there, they wait in a row just above the bottom tool dock. [Before and after](docs/verification/selection-tools.jpg) To keep these tools and the connector bar in that row all the time, open **Settings → Canvas** and set **Selection tools** to **Above tool dock**. [Both choices](docs/verification/selection-tools-dock.png)

Select a connector to show [one compact bar](docs/verification/connector-inspector.png) above it. If there is no room above, the bar moves to a row over the tool dock. Choose **Straight**, **Bent** or **Yarn** directly. **Color**, **Stroke** and **Arrowheads** show the current look, and each opens a small panel. Every choice applies immediately and is one undo step. Choose **Label** or press **Enter** to edit the label. The text controls replace the bar until you finish. **Alt + F10** moves focus to the bar, the arrow keys move along it, and **Esc** goes back one level. [Narrow window](docs/verification/connector-inspector-narrow.png)

Press **Y** for [detective-board yarn](docs/verification/yarn-flow.gif). Drag from any spot on an element to any other: the pins stay at those spots as elements move and resize. Drop near the middle of a side to dock there instead. Drag a pin to move or reattach it, and select the thread to recolor it or switch to an ordinary route. Turn off **Yarn physics** in Settings to keep yarn still. Your system’s reduced motion setting does the same.

Press **/** or choose **More shapes** to search [built-in shapes and symbols](docs/verification/shapes.png) for flowcharts, infrastructure, cloud services and aircraft. Search takes everyday words and AWS service names, such as `decision`, `login`, `s3` or `drone`. Use the arrow keys and **Enter** to choose, then click or drag on the canvas, or press **Enter** again to place it in the middle. **More shapes** is also [at the end of a new arrow](docs/verification/shapes-flow.gif), and **Change shape** in the color bar or right-click menu swaps the artwork. The label, color, connectors and yarn pins stay.

Choose **Pen** (**P**). Click for a corner or drag to pull Bézier handles. The dashed line previews the next segment. Click the first anchor to close the path, or press **Enter** or switch tools to finish an open path. **Esc** discards the draft. Double-click a finished path or select it and press **Enter** to edit its points. Drag an anchor or handle; hold **Alt** to move a handle independently. Use the color bar for the line color, or switch to **Fill** on a closed path. Save JSON keeps the path editable; PNG and SVG exports keep its appearance.

In **Select** (**V**), [drag from empty canvas](docs/verification/selection-layers.gif) to select shapes whose bounds you touch and connectors whose paths you cross. Enclose a whole section frame to select it, or drag inside it to select individual contents. **Shift + click** toggles one item; **Shift + drag** adds to the selection. Drag a corner handle to resize around the opposite corner. When two or more shapes or sections are selected, the four handles resize them together without grouping them. Drag a selected item to move the set, or use the arrow keys to nudge it (**Shift** for 10-unit steps). Click empty canvas or press **Esc** to clear; **Esc** during a marquee cancels it without changing the previous selection.

Dragged items [snap to nearby objects](docs/verification/snap-guides-dark.png) and show a guide on each axis that lines up. The edges at a dragged corner [snap the same way](docs/verification/snap-resize.png), to nearby edges and centers, when you resize one item or resize several together. Minimum sizes and proportions always win, and a guide shows only where the result meets it. Hold **Ctrl/⌘** while dragging to move or resize freely. The magnet beside Undo turns **Snap to objects** and **Snap to grid** on or off, as does **Settings → Canvas**. Both choices stay on this device. Select two or more shapes, groups or sections to align their edges or centers from the toolbar above the selection.

Each side of a shape or section has [stops at 25%, 50% and 75%](docs/verification/quarter-anchors.png). They appear while you aim a connector. Drag an attached end along the side to put it anywhere between them. Hold **Ctrl/⌘** to ignore the stops. The place stays proportional when the shape moves or resizes. A drop well inside a shape uses the middle of the nearest side. Library shapes without straight sides, such as a star, keep their own four points.

Connectors also attach to a [section’s border](docs/verification/section-anchors-dark.png). Draw to or from any point along it, or drag an existing end there. A shape near the border takes priority, and the section’s interior stays open.

With the canvas focused, press **Ctrl/⌘ + A** to select every object and connector, including those offscreen. **Ctrl/⌘ + C** copies the selection, and **Ctrl/⌘ + V** pastes editable copies near the pointer. Right-click a selection for **Copy**, or empty canvas for **Select All** and **Paste**. If the browser blocks the Paste menu action, use the keyboard shortcut. Each paste takes one undo step.

To paste into another editable drawing, switch boards in the **same browser tab or desktop window** without reloading. Shapes, Pen paths, bundled symbols, sections, groups, and internal connectors keep their layout and formatting. Code panels copy with their source, and sheets and tables with their cells, view and style. Floating notes copy with their text, unless it contains a review link. Cross-board paste skips section notes, images, link cards, custom drawing instances, and connectors to excluded objects. It removes hyperlink targets and blanks labels containing recognizable links or Vic Jam grants. Copy only visible text you intend to share. The cross-board limit is 256 objects and 1 MiB; nothing but a marker goes onto the system clipboard. In the original open board, local notes and asset-backed objects still copy as before, without linked Notion sources.

Select multiple shapes or Pen paths, then right-click and choose **Group** or press **Ctrl/⌘ + G**. Clicking any member selects the group. Drag a member to move the whole group without changing the stack or disconnecting arrows. **Ungroup** (**Ctrl/⌘ + Shift + G**) restores independent editing. Group, move and ungroup each take one undo step. Save JSON keeps group membership.

A shape label can move on its own. Right-click a box, diamond, ellipse or symbol and choose **Make label movable**. Drag the shape or its words to move both. Double-click the words to select them alone, then drag them. **Re-center label** puts them back and **Fix label** returns them to the shape. To make new labels movable, open **Settings → Canvas** and set **New shape labels** to **Movable**. See [movable shape labels](docs/designs/board-format.md#movable-shape-labels) for the rules and keys. [Example](docs/verification/movable-labels.png) · [Dark](docs/verification/movable-labels-dark.png) · [Selected](docs/verification/movable-labels-selected.png) · [Narrow](docs/verification/movable-labels-narrow.png)

Right-click a finished Pen path or a group of vector shapes and choose **Save as custom drawing…**. Find it by name under **Custom Drawings** in the picker. Right-click its tile (or press **Shift + F10** on it) to rename it. Each placed copy stays linked to the drawing’s name, but the original remains editable and unchanged. Star built-in or custom shapes to keep them in **Faves**. **Recents** updates only after placement. Drawings, favorites and recents stay with this board, including in Save/Open JSON.

Right-click a selected item to move its layer without losing the selection. **Ctrl/⌘ + ]** brings it forward, **Ctrl/⌘ + [** sends it backward, and **]** or **[** moves it to the front or back. Each command stays within the selected shapes’ or section frames’ sibling stack. Connectors stay attached and above section backgrounds. The order is saved with the board.

Right-click empty canvas or a section for **Create**. With the canvas focused, tap **Space** to open it at the last canvas pointer position (or the center). Tap **Space** twice quickly to switch to the command palette, or hold **Space** and drag to pan. To run a Create row, release **Space**, then press its underlined letter: **B** for Basic or **S** for Shapes, for example. Category rows repeat the last action you used there, and the menu header [names it](docs/verification/create-menu.png); **▸** or **→** opens the other choices and **←** goes back. **Section** places a section directly at the saved point. **Recent shapes** opens the board’s recents instead. **More shapes…** in that submenu searches the full picker and uses the same saved point without another canvas click. For a connector choose **Lines**, then click to finish; on an object, choose **Start arrow here** or **Start yarn here**. An end on the canvas stays at that spot. On objects, arrows dock to a side; yarn docks near a port or pins to the spot you click. **Esc** cancels the preview. Use **Connect right** to create a neighboring shape instead, or right-click a [connector](docs/verification/context-connector.png) to change its route. **Shift + F10** or the **Menu** key opens actions for the selection. Use **↑/↓**, **Home/End** and **Enter**; **Escape** or **Tab** dismisses. Text fields keep their native menus.

Paste one HTTP(S) URL on the canvas to add a [movable link card](docs/verification/link-cards.png). Drag the card or use its arrow to open the source. Paste in a label still inserts text. A copied image takes precedence over its source URL. **The full URL, including query and fragment, travels with the editable board.** Remove private information before sharing.

Paste, reopening and [read-only review](docs/verification/link-review.png) never contact the source. On a selected English Wikipedia article, GitHub repository, YouTube watch or `youtu.be` link, or Vimeo video link, **Load preview** contacts the provider’s public API from your device. It sends only the article, repository or video identifier, not cookies, referrers, tracking parameters, privacy hashes or fragments. Wikipedia, YouTube and Vimeo can add a thumbnail from their own image hosts. The provider sees your IP and the requested identifier. Text and a small JPEG copy are saved with the board. **Remove preview** drops that copy from the current revision. Only opt in for references you are comfortable sharing, including unlisted YouTube videos that anyone with the link can view.

Other URLs keep an openable link. If the provider blocks the request or you are offline, the link still works as a card. If only the image fails, the text remains. Static PR previews block new metadata requests but still display previews already saved in a board. See [YouTube’s oEmbed endpoint](https://oembed.org/providers/youtube) and [Vimeo’s oEmbed privacy rules](https://help.vimeo.com/hc/en-us/articles/12427906892689-Use-oEmbed-with-private-videos).

Paste a PNG or JPEG on the canvas with **Ctrl/⌘+V**. Drag the image to move it or drag a corner to resize without stretching. Select it and choose **Frame** or press **F** to show it as a card. Press again for the plain image. Cloud boards sync pasted images automatically; on a local draft they stay in this profile until you publish for review. **Save JSON** writes editable JSON with references that need the original profile’s image storage. Clearing site data removes local images.

[Selected image](docs/verification/image-selected.png) · [Framed and plain](docs/verification/image-frame-wide.png) · [Desktop](docs/verification/image-tauri.png) · [Review link](docs/verification/image-review.png)

Open the **File menu** with the down arrow beside the board name. In the protected web app, **New board** creates a cloud board and opens its `/b/<uuid>` address immediately. The app saves changes, section notes and pasted images automatically. **Share** copies the edit link: anyone with the link who can sign in to the site can edit. **My documents** lists your cloud boards and, separately, local drafts and unsynced recovery drafts. The home page resumes the last board you opened; a direct link takes precedence. If a save can’t finish, use **Retry** or **Keep as local draft**. In a conflict, **Open cloud version** leaves your unsynced copy in Recent boards.

When a cloud board is open in more than one window, avatars beside its name [show who is here](docs/verification/presence.png). Your own windows say **You** with **Web** or **Desktop**. Other people show a name and their pointer. Select the avatars to go to a pointer or to change your own name, which starts as a California park or landmark. Saved changes appear in the other windows by themselves, usually in one to two seconds. If you are in the middle of an edit, the new version waits until you finish. Undo starts over after it appears. If two windows change the board at the same time, the later save stops and its edits stay in a recovery draft.

To discuss a cloud drawing, press **C** and select an item or an empty place. **Enter** posts and **Shift + Enter** starts a new line. The pin [stays with its item](docs/verification/comments-thread.png), and other people can reply, resolve or reopen. The speech bubble beside the board name shows how many conversations are open, and a dot marks something new. Its list goes to a pin. Comments are not part of the drawing, so exports and review links do not contain them.

Open a drawing's **⋯** menu and choose **Hide from this list** to remove a local draft from the list in this profile (the palette’s **Remove from Recents** also works for cloud boards). This does not delete a drawing or change any link or access. Open a local draft from **Hidden local drafts** or open a cloud board through its existing link to return it to the list. Reloading or resuming the current board does not restore its entry.

**My documents** follows you across machines. Signing in through the site’s existing Access login shows the cloud boards you created or opened on any device, with last-opened and last-edited times, [search and sort](docs/verification/my-documents.png) (last opened, last edited, title A–Z) and [light](docs/verification/my-documents-light.png) and [narrow](docs/verification/my-documents-narrow.png) layouts. The **⋯** menu on each row or card holds its actions. **Rename** commits a revision-checked title to the board. **Remove from my documents** only hides it from your list on every device; the drawing, its links and other people’s lists are unchanged, and **Undo** restores it. Opening a board link, or **New document**, adds it again. Under **Add documents**, paste a board address, or choose **Add from this browser** once to bring in boards remembered here before this feature (only boards your account can edit; boards you removed stay removed; on a shared browser, add them only if they are yours). If the network drops after My documents has loaded in this tab, the [last list saved on this device](docs/verification/my-documents-offline.png) stays readable and is marked as possibly out of date. A freshly loaded page that can’t confirm who you are shows no saved titles at all. If a new or opened board can’t be added to My documents, a **Not added to My documents yet** notice keeps it visible with **Retry**; an expired session shows [Sign in again](docs/verification/my-documents-signin.png). **On this device** drafts are never uploaded by listing or opening them and work without signing in. Deleting is a separate, permanent action, described below.

My documents opens as a gallery with a [large picture of each drawing](docs/verification/documents-gallery-light.png). The side rail switches between **Cloud documents** and [**On this device**](docs/verification/documents-device.png). A crossed-out cloud beside **On this device** means that it holds unsynced changes. Each card shows its title and one line: a warning if the drawing needs attention, or else the time it was last opened or edited. The list shows both times. Choose **List** at the top for rows. This browser profile remembers that choice. Previews are drawn in the browser from the drawing itself, on white paper in both [themes](docs/verification/documents-gallery-dark.png), and are never stored or uploaded.

To delete a drawing, open its **⋯** menu and choose **Delete drawing…**. The [confirmation](docs/verification/documents-delete-light.png) names the drawing, says who loses it and offers **Save a JSON copy first** (without its pictures). Deleting [cannot be undone](docs/verification/documents-delete.gif).

- **Cloud drawings** are deleted for everyone. Only the person who created the drawing can delete it. Other people see **Deleted by its creator** in their list, and the old address says that the drawing was deleted.
- **Local drafts** are deleted from this profile, on the web and in the installed app. Pictures that another drawing uses stay. A review link that you made from the draft keeps working until you revoke it in **Share**, so revoke it before you delete the draft.
- **Open editors** keep the deleted drawing on screen, read-only, with **Save JSON copy** and **Keep as local draft**. Cloud edits that never saved stay under **On this device** as a recovery copy.

Bookmark [My documents](https://jam.victoryfor.dev/documents) to open the library without opening or creating a board. In the installed app, choose **File → My documents**. You can sign in there to use your cloud drawings in the app, or choose **Open My documents on the web** to use your browser. Local drafts stay on this device; nothing is uploaded.

[Direct library page](docs/verification/documents-direct.png) · [Dark](docs/verification/documents-direct-dark.png) · [Narrow dark layout](docs/verification/documents-direct-narrow.png)

**Save JSON** (**Ctrl/⌘ + S**) still writes an editable copy. **Open JSON** and previously saved local drafts stay local. Desktop keeps its local drafts, its files and its explicit publish workflow, signed in or not. Keep a file backup before switching profiles or clearing site data.

For read-only review of a local draft with the [board service](docs/designs/board-service.md#review-a-board), choose **Share → Create review link → Copy review link**. Reviewers need site access. Use **Publish revision** to update the same link and **Revoke review link** to block future reads. A local Wrangler link works only on this computer.

To point reviewers at one decision, right-click a section title and choose [**Copy section review link**](docs/verification/section-link.gif), or select the section and choose [**Share**](docs/verification/section-link-share.png) from the file menu. The link [opens at that section](docs/verification/section-link-review.png) and keeps working after you rename, move or nest it elsewhere. It is the same read-only link with a starting point, so reviewers can still see the whole board. If no link exists yet, Share asks you to create one first. [Phone width](docs/verification/section-link-narrow.png) · [Desktop](docs/verification/section-link-tauri.png)

Agents can [read graph v1, preview validated edits and commit a labeled connected shape](docs/designs/agent-interface.md) through the same private board service. Viewer and owner grants remain separate; revisions and retained request IDs protect human edits and retries. The executable loopback example uses only synthetic data.

**Cloud drawings in the desktop app (macOS and Linux):** Choose **File → My documents → Sign in**. Your browser opens the site. Complete any Access prompt, enter the [code from Vic Jam](docs/verification/desktop-cloud-signin.png) and choose **Connect desktop**. Keep both browser windows open. The app then shows [the same gallery](docs/verification/desktop-cloud-gallery.png) as the site. You can open, create, rename and edit those drawings, and changes save by themselves.

Signing in is optional and never uploads a local draft. If the connection ends, [keep drawing and choose **Sign in again**](docs/verification/desktop-cloud-reconnect.png). Your edits wait on this computer and sync after you connect as the same account. If someone else saved first, your edits stay in a recovery draft. A connection lasts at most one hour. **Settings → Cloud** shows the connection and has **Sign out**. Signing out removes cloud titles and pictures from the app. It keeps edits that did not sync, hidden until the same account signs in again. To delete a cloud drawing, use your browser.

**Desktop sharing (macOS and Linux):** The same sign-in also works for review links. Choose **Share → Sign in**. Complete Cloudflare Access in your default browser, then enter the two-minute code from Vic Jam and choose **Connect desktop**. Only use a code from your own app. Allow the pop-up and keep both windows open. Return to Vic Jam and choose **Create review link** separately. Signing in never publishes your draft. Only people authorized for [the main site](https://jam.victoryfor.dev) can use a link; the current policy is owner-only.

**Sign out** disconnects the app, not your browser, and does not revoke links. Reconnect after an hour, a closed window or an expired browser login. **Save**, **Open** and drawing work without a connection. [Desktop panel](docs/verification/desktop-sharing.png) · [Browser pairing](docs/verification/desktop-pair.png)

Select a shape to format its whole label, or double-click and select just a few words. For a connector, edit the label to show the same controls. **Ctrl/⌘ + B**, **I**, **U** and **Shift + X** toggle bold, italic, underline and strike. While editing, use **Ctrl/⌘ + E** for code or **Ctrl/⌘ + K** to link selected text. **Alt + F10** focuses the toolbar; use the arrow keys and **Esc** to return. A short line under a button means only part of the selection has that style. **Shift + Enter** adds a line; **Enter** commits the label as one undo step. Ctrl/⌘-click a saved web link to open it in the browser.

[Before formatting](docs/verification/labels-before.png) · [After formatting](docs/verification/labels-after.png)

Mixed selection: [desktop light](docs/verification/labels-mixed.png) · [desktop dark](docs/verification/labels-mixed-dark.png) · [narrow light](docs/verification/labels-mixed-narrow.png) · [narrow dark](docs/verification/labels-mixed-narrow-dark.png)

Edit the name directly or choose **File menu → Settings**. Under **Document**, change the board name and press **Enter** or **Rename**. **Esc** discards the draft name. The arrow keys move between the categories. Under **Appearance**, choose System, Light or Dark. The same choices appear under **Appearance** in the file menu. Appearance changes immediately on this device and stays out of shared files and undo history.

In a code panel, **Tab** indents by 2 spaces. To use 4 or 8, open **Settings → Code editor** and choose an **Indent width**. The width applies to open panels at once and also sets how wide a tab character looks. It never changes existing source. Code already indented with tabs keeps tabs.

Select one or more shapes or text boxes and open **Appearance**. Every choice applies as you make it, so there is no Apply or Cancel. **Fill** and **Stroke** each take a style (none, solid, hatch or dashed and dotted), a preset swatch, a recent color or a custom color, and a stroke weight. **Layer** fades the object and its label. Clicking a swatch or style is one undo step. Dragging a slider or the color plane previews live and writes one undo step on release. **Esc** while dragging, or on text that is not valid, restores the original. Otherwise **Esc** closes the panel and keeps what you applied, and **Ctrl/⌘ Z** works while it is open. With a mixed selection the controls read **Mixed** and change only the property you touch. Open Pen paths have no background; icons and placed custom drawings still support layer opacity.

Select a shape and choose the multicolor swatch beside the presets to pick a custom color with a color plane, a hue slider and a hex field that takes 3 or 6 digits (and an eyedropper where the browser supports it). The shape previews while you drag or type, and releasing, **Enter** or leaving the field applies it as one undo step. **Esc** discards a drag or invalid text. There is no Apply button. Recently applied colors appear first and stay in your local profile; live previews are never remembered. New shapes in Dark use muted fills; changing appearance doesn’t recolor existing shapes. [Desktop example](docs/verification/native-fill.png) · [Narrow layout](docs/verification/color-narrow.png)

Click a shape in the [bottom toolbar](docs/verification/compact-toolbar.md) to expand its options vertically above the icon. Choose a fill and **S**, **M** or **L**, then click the canvas to draw. Press **Escape** or click the same tool to hide its options without changing tools. **Section** sits alone at the end of the dock and has no options.

Use **Font and size** beside the formatting buttons for Simple, Bookish, Technical, Scribbled or the more legible Handwritten, five presets and a custom size that applies on **Enter** or when you leave the field. In a text box, type `# `, `- `, `- [ ] `, `1. ` or `> ` (or use the second toolbar) for headings, nested lists, task lists and quotes, click a checkbox to check it, close `**bold**`, `*italic*` or `` `code` `` to format it, and use **Shade** for a subtle background. [Editing](docs/verification/text-structure-editing-dark.png) · [Shaded, light](docs/verification/handwritten-shaded-light.png) · [Font comparison](docs/verification/handwritten-font-comparison.png) [Web](docs/verification/font-menu.png) · [Narrow](docs/verification/font-narrow.png) · [Tauri](docs/verification/native-fonts.png)

![Vic Jam with the file menu collapsed above a release review](docs/verification/compact-closed.jpg)

<details>
<summary>Settings, night canvas, narrow layout and desktop views</summary>

![Document, Canvas, Code editor and About panes in light and dark](docs/verification/settings.png)

[Settings at phone width](docs/verification/settings-narrow.png)

On web or desktop, open **File → About this build** for the short revision and local build time. **Copy** includes the full revision and exact UTC timestamp when available. **Recent changes** lists the hash and message of the latest 25 commits, in `git log` order from that revision. For container and archive builds, see [Build identity](docs/delivery.md#build-identity).

[Local drafts](docs/verification/local-drafts.png) · [Narrow layout](docs/verification/local-drafts-narrow.png) · [Desktop drafts](docs/verification/local-drafts-native.png)

[File menu](docs/verification/compact-menu.jpg) · [Phone menu](docs/verification/compact-menu-narrow.jpg) · [Box options](docs/verification/compact-box.jpg) · [Compact on desktop](docs/verification/compact-native.jpg)

[Share controls](docs/verification/share-link.png) · [Read-only review](docs/verification/review-link.png)

![Night appearance and grid](docs/verification/board-dark.png)

The charcoal canvas uses gray dots and connectors. Changing appearance keeps the diagram’s original colors.

| Client | Light | Dark |
| --- | --- | --- |
| Browser at phone width | [Light](docs/verification/board-narrow.png) | [Dark](docs/verification/board-narrow-dark.png) |
| Tauri desktop | [Light](docs/verification/board-native.png) | [Dark](docs/verification/board-native-dark.png) |
| Tauri at minimum width | [Light](docs/verification/board-native-narrow.png) | [Dark](docs/verification/board-native-narrow-dark.png) |

[Zoomed-out grid after panning](docs/verification/board-grid.png)
</details>


- [Human Requests](docs/human-requests.md) records the product scope and priority order.
- [Product feedback](docs/feedback.md) carries field feedback across generations.
- [ORCA delivery process](docs/delivery.md) covers issue selection, design review, draft PRs and handoffs.
- [Implementation plan and GitHub issues](docs/designs/visual-rfc.md) gives the delivery sequence and acceptance checks.
- [FigJam field notes and screenshots](docs/learning/figjam/README.md) document the interactions behind the plan.
- [Editor comparison](docs/learning/editor-options.md) evaluates React Flow, tldraw, a custom approach and BlockNote.
- [Setup record](docs/designs/scaffold.md) covers provenance, verification and limitations.

## Get started with an agent

For a cloud drawing, open **Settings → Agents**, grant Read or Edit for up to 24 hours, then download the connector and copy the setup command and handoff. Use Node 22+ and cloudflared on the agent machine. In a fresh chat, start with `board_guide` and `board_graph`. The connector handles Access sign-in. You can turn access off in Settings. [Codex walkthrough](docs/agent-clients/README.md#connect-codex-to-a-cloud-drawing) · [Portable agent skill](.agents/skills/vicjam-mcp/SKILL.md)

Run `./cli/vicjam.mts --help` from the checkout (Node ≥22.19, no install). Start with the [board-files skill](.agents/skills/vicjam-board-files/SKILL.md) to inspect, validate, edit and reopen a synthetic `.vicjam.json` without publishing it.

For published boards, load the [board-operations skill](.agents/skills/vicjam-board-operations/SKILL.md). The [MCP client guide](docs/agent-clients/README.md) has copyable configs for OMP, Pi, Codex, Claude Code and OpenCode2, plus a loopback-only rehearsal. Hosted use is a separate opt-in; site Access and board grants serve different purposes.

## Run it

Use Node.js 24 and Rust 1.95. Install the platform's [Tauri build prerequisites](https://v2.tauri.app/start/prerequisites/) for the desktop build.

### Desktop

```sh
npm --prefix app ci
npm --prefix app run tauri -- dev
```

The native app embeds the Rust bridge and uses Tauri IPC. Docker is optional. To build a local macOS bundle, run `npm --prefix app run tauri -- build --debug --bundles app`. The app is under `target/debug/bundle/macos`. Use `npm --prefix app run tauri -- build` for your platform's normal release bundles and configure signing for distribution.

To explicitly set build identity in a Linux release bundle, use the [release build command](docs/delivery.md#build-identity).

### Browser with Docker Compose

```sh
docker compose up --build --wait
node scripts/check-gateway.mjs
```

Open `http://127.0.0.1:8787`. Set `VIC_JAM_PORT` to change the host port. The port mapping is loopback-only. The demo gateway has no authentication and is intended for local development. Shut it down with `docker compose down`.

### Browser without Docker

```sh
npm --prefix app ci
npm --prefix app run build
cargo run --locked -p gateway
```

The gateway serves `app/dist` and `/api` at `http://127.0.0.1:8787`. `BRIDGE_BIND` and `WEB_ROOT` override the listen address and web directory. For hot reload, leave the gateway running and run `npm --prefix app run dev` in another terminal. Open `http://127.0.0.1:1420`. To point Vite at a different gateway, set `BRIDGE_URL` when starting Vite.

## Anatomy

| Path | Role |
| --- | --- |
| `app/src/board` | Shared editor, geometry, file handling and versioned document |
| `crates/bridge-core` | Versioned Rust data and application behavior shared by both runtime paths |
| `crates/gateway` | Axum server with `GET /api/health`, `GET /api/snapshot` and same-origin static serving |
| `app/src-tauri` | Native shell, Save/Open dialogs and demo bridge |
| `app/src/bridge.ts` | Transport selection and shared response validation |
| `app/src/components/instrument` | Shared React source installed by the Instrument UI shadcn registry |
| `.agent/skills` | Contributor workflows for the bridge, desktop, Compose and workspace UI |
| `.agents/skills` | Reusable product skills for board files and board operations |
