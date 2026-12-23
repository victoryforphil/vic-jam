# Product feedback

This record stays with Vic Jam across generations, renderer changes and even a greenfield reimplementation. Read it alongside [Human Requests](human-requests.md) before design, issue selection and acceptance review. An issue closing marks delivery in that generation. Retain the original intent and recheck it against future builds.

Append dated entries with stable IDs, the observed context, user intent and tracking links. Record corrections as dated follow-ups. Keep proposed controls, defaults and test criteria in the issues so they can evolve without rewriting what the user asked for.

## 2026-12-21 · First local board

| ID | User intent | Implementation and proposed checks |
| --- | --- | --- |
| F01 | Choose arbitrary custom colors while keeping the fast preset choices. | [#31 Custom colors](https://github.com/victoryforphil/vic-jam/issues/31) |
| F02 | Investigate the fit of Instrument UI, use it more broadly wherever it fits and explain gaps. | [#32 Instrument UI](https://github.com/victoryforphil/vic-jam/issues/32) |
| F03 | Give right-click useful actions for the current canvas context. Keep normal text editing where appropriate. | [#33 Context menus](https://github.com/victoryforphil/vic-jam/issues/33) |
| F04 | Support dark mode. | [#34 Dark appearance](https://github.com/victoryforphil/vic-jam/issues/34) |
| F05 | “make sure all text elements get the similar rich formatting.” Include standalone text, shapes, cards, section titles and connector labels. Align with section notes where appropriate. | [#37 Rich formatting](https://github.com/victoryforphil/vic-jam/issues/37) |

### 2026-12-21 · F02 decision after trying the comparison

The user chose Instrument UI going forward. This supersedes the exploratory wording in F02. Finish the in-flight batch and land the current board baseline. Pause unrelated pickups for [one coordinated migration](https://github.com/victoryforphil/vic-jam/issues/32), then resume the queue after review, testing and merge. Keep existing boards usable throughout. Formatting must travel with the JSON.

The approved reference has dark controls, a light dotted canvas, a top file bar, shared shape and connector formatting, floating drawing and zoom tools, and a bottom status bar. See the F04 follow-up below for the night appearance.

### 2026-12-21 · F04 grid and full dark mode

FigJam’s grid in dark mode is a specific pain point. Include [#34](https://github.com/victoryforphil/vic-jam/issues/34) in the [Instrument UI migration](https://github.com/victoryforphil/vic-jam/issues/32). Keep the grid visible but quiet as the board pans and zooms. Day and night should feel coherent across the canvas, labels, connectors, controls, menus, sidebars, focus and dialogs. Preserve user colors and content. Verify both appearances on web and Tauri with screenshots.

### 2026-12-21 · F06 quality of interaction

While trying the editor the user found the interface rough and asked for a more refined, mature and smoother experience. Carry this expectation into future generations. Keep familiar locations, editing speed and existing boards intact. Track the first pass with [#32](https://github.com/victoryforphil/vic-jam/issues/32) and [the Instrument UI migration](https://github.com/victoryforphil/vic-jam/pull/43). Recheck visual hierarchy and real gestures at desktop and narrow widths in both appearances.

### 2026-12-21 · F07 settings

Give Vic Jam a discoverable FigJam-like home for document settings, theme and related options. Distinguish changes to the board from personal preferences. A theme change must never change shared content. [#45 Settings](https://github.com/victoryforphil/vic-jam/issues/45) follows the shell and theme migration.

### 2026-12-21 · F08 typography

Give text at least as much font choice as FigJam. Use the same options across editable canvas text and preserve them when saving and reopening. Track [families and sizes #48](https://github.com/victoryforphil/vic-jam/issues/48) and [rich formatting #37](https://github.com/victoryforphil/vic-jam/issues/37).

### 2026-12-21 · F09 visual color picker and UI quality

For [custom colors #31](https://github.com/victoryforphil/vic-jam/issues/31), make selecting a color by eye immediate. Keep precise input available. Apply the same care throughout Vic Jam. Before handing off a feature, use the actual controls and refine anything that feels unfinished, hard to find or unnecessarily indirect.

### 2026-12-21 · F10 neutral dark mode

The user found the dark canvas too blue and prefers neutral charcoal and gray. Use neutral surfaces, a quiet gray grid and subdued dividers. Reserve a restrained accent for focus and selection. Preserve authored colors, and recheck labels, connectors and grid visibility after panning and zooming in both clients. [#50 Neutral dark mode](https://github.com/victoryforphil/vic-jam/issues/50) follows F04.

### 2026-12-21 · F11 ongoing Instrument UI contributions

As the app evolves, pass reusable controls and missing behavior to the dedicated Instrument UI chat with screenshots and source paths. That chat owns the framework issues, PRs, review and merges. Adopt official controls once available. Keep board state, placement and tool behavior here. Avoid duplicate framework work.

- [Visual picker](verification/color-dialog.png) in [custom-fill.tsx](../app/src/board/custom-fill.tsx) relates to [Instrument UI #40](https://github.com/victoryforphil/instrument-ui/issues/40). Keep preview and one-step commit separate.
- [Compact layout #55](https://github.com/victoryforphil/vic-jam/issues/55) uses the released toolbar appearance and popover as its integration target. Active tool and expanded options are independent.

### 2026-12-21 · F12 dark sections

For [nested sections #14](https://github.com/victoryforphil/vic-jam/issues/14), use a subtle lighter gray over the dark canvas by default. Keep the grid and crossing connectors visible through overlapping sections. Titles, boundaries and selection should remain distinct three levels deep without washing out the background or requiring a shade adjustment.

The user liked the current direction. Keep the quiet frames and attached title tabs shown in the [light](verification/sections.png) and [dark](verification/sections-dark.png) examples.

### 2026-12-21 · F13 compact horizontal toolbar

Offer a compact layout with a crisp horizontal toolbar that fits its controls. Clicking a tool should reveal its options next to it and leave the drawing clear once dismissed. Keep all existing actions, shortcuts and familiar tool positions. Use a synthetic RFC to compare the layouts in Chrome and Tauri. Coordinate shared components with Instrument UI. [#55 Compact toolbar](https://github.com/victoryforphil/vic-jam/issues/55) tracks this request.

### 2026-12-21 · F13 clarification

Choose the compact variant with a React prop, not a user setting. Expand tools vertically above the horizontal dock. Collapse the file bar to Vic Jam, the editable file name and a down arrow for the remaining actions.

### 2026-12-21 · F14 framed images

Let a pasted image look like a framed card, in the style of Figma, with a toggle on each image that can be reversed. Keep images plain unless the user frames them. The frame is presentation only. It must never move, resize or replace the picture. Track with [#73](https://github.com/victoryforphil/vic-jam/issues/73), following [pasted images #19](https://github.com/victoryforphil/vic-jam/issues/19). Carry the frame into [section exports](https://github.com/victoryforphil/vic-jam/issues/16).

### 2026-12-21 · F15 detective-board yarn

The user wants the feel of a detective board: red yarn held by pushpins that can go anywhere on an element, beside the familiar arrows rather than instead of them. It should feel physical, sag naturally and settle gently when something moves, take custom colors, and let people turn the motion off. Existing connector habits and shortcuts stay as they are. [#86 Yarn connectors](https://github.com/victoryforphil/vic-jam/issues/86)

After seeing the first version the user asked for it to be a little less shiny and cartoonish. Keep pins and thread matte: no highlights, heavy outlines or candy colors.

### 2026-12-21 · F16 controls follow the appearance

While trying section notes in a narrow Orca pane, the user saw no editor and found light and dark colors in conflict, both there and across the other controls. A section click should open its notes at any width. In light mode, menus, toolbars, dialogs and the notes panel are light too. This supersedes the dark controls in the F02 reference. Dark mode is unchanged. Track with [#22](https://github.com/victoryforphil/vic-jam/issues/22).

### 2026-12-21 · F17 selection and layer order

Make multi-select feel like a normal canvas gesture: drag from empty space, use Shift to add or toggle, and move the result together even when it includes nested sections. Keep panning, editing and connector handles familiar. Provide layer commands beside related context actions and through familiar shortcuts. Preserve relative order, section ownership and attached arrows, and show the same stacking after reopening or following a review link. Track with [#92 selection](https://github.com/victoryforphil/vic-jam/issues/92) and [#93 layer order](https://github.com/victoryforphil/vic-jam/issues/93).

### 2026-12-21 · F18 shape library

The user wants shape search to feel like FigJam: familiar tools keep their places and shortcuts, and a searchable library sits beside them. It should be polished and cohesive, use only original artwork, and produce readable SVG, PNG and graph data. [#13 Shape library](https://github.com/victoryforphil/vic-jam/issues/13)

### 2026-12-21 · F19 Custom drawings

Draw precise paths with the canvas Pen and keep them editable after saving and reopening. Group separate paths and shapes without flattening or restacking them. Reusing a drawing from the shape picker is a separate step. Track [#98 Pen](https://github.com/victoryforphil/vic-jam/issues/98), [#96 Groups](https://github.com/victoryforphil/vic-jam/issues/96) and [#99 Reuse drawings](https://github.com/victoryforphil/vic-jam/issues/99).

### 2026-12-22 · F20 section title rename

Double-clicking a section title should select the entire title immediately, with a legible highlight in both appearances. Typing replaces it, Escape cancels, and later clicks can still place the caret. Keep single-click notes. [#108 Section title rename](https://github.com/victoryforphil/vic-jam/issues/108)

### 2026-12-22 · F21 section Notes action

Make Notes easy to find without competing with the section title. Keep it distinct from renaming, and keep the fill palette away from nested title rows and their Notes actions. [#111 Section Notes action](https://github.com/victoryforphil/vic-jam/issues/111)

### 2026-12-22 · F22 section selection targets

Clicking empty space in a section should select the innermost section without opening Notes. Make the border forgiving on both sides at any zoom. Actual objects and controls take priority, and empty-space drag still supports marquee selection or pan. [#112 Section selection targets](https://github.com/victoryforphil/vic-jam/issues/112)

### 2026-12-22 · F23 edit inside a group

Grouped shapes could be moved but not resized, and the only way to scale or move one member was to ungroup first. Resizing the group should work from its four corners, and double-clicking a member should select just that member, so it can move and scale while staying in the group. Escape returns to the whole group. Existing text editing and shortcuts keep working, and the movable shape-label work builds on this. [#179 Group resize and member drill-in](https://github.com/victoryforphil/vic-jam/issues/179), blocking [#180](https://github.com/victoryforphil/vic-jam/issues/180). Evidence: [group scaled, then one member resized](verification/group-editing.png).

Follow-up, 2026-12-22: the user asked for snapping while scaling. Moves already lined up with nearby objects and the grid, but a dragged corner did not. Single items and groups now use the same magnet settings, guides and Ctrl/Command bypass. [#224 Snap while resizing](https://github.com/victoryforphil/vic-jam/issues/224). Evidence: [group scaled to a guide](verification/snap-resize.png).

### 2026-12-22 · F24 formatting applies immediately

The user asked for color and style changes to take effect from the gesture, with no Apply step, and for the formatting menus to be smoothed out and matured after a design review. A choice applies on click. A drag or typed value previews live and commits one undo step on release, Enter or blur. Escape cancels an active drag or invalid text, otherwise it closes without reverting what was applied. Mixed selections change only the touched property. Appearance is one compact panel (Fill, Stroke, Layer) and the custom picker lives inside it. Custom font size follows the same model. Review notes and mock: [#181](https://github.com/victoryforphil/vic-jam/issues/181#issuecomment-7977002900). Recheck against future builds that no color or style control reintroduces Apply or Cancel.

### 2026-12-22 · F25 connector controls stay compact and near the line

The user found the connector controls too large. A font bar sat above an almost full-width strip with a palette and three select fields, and the two bars hid nearby work. They asked for one compact bar immediately above the selected item. If that cannot fit, a selection-only row just above the bottom tool dock is preferred over detached controls at the top center. The bar must stay clear of the item and its handles, and it must disappear with the selection. Text controls appear only while the label is edited. Routes, colors, yarn, stroke, weight, all four arrowhead pairs and undo must keep working. [#199 Connector bar](https://github.com/victoryforphil/vic-jam/issues/199) covers connectors, and [#201](https://github.com/victoryforphil/vic-jam/issues/201) covers shapes. Evidence: [before and after](verification/connector-inspector.png) and [narrow window](verification/connector-inspector-narrow.png).

### 2026-12-22 · F26 tools next to the clicked item

The floating toolbar appeared far from the clicked item. Keep a compact set of tools just above the selection. Without room there, use a selection-only row just above the bottom tool dock, not a detached bar at top center. Remove it on deselection and keep the item and its handles clear. This replaces the F21 rule only in form: the tools still stay off other section title rows. Connectors keep their own inspector. [#201 Tools next to the clicked item](https://github.com/victoryforphil/vic-jam/issues/201)

### 2026-12-22 · F27 movable shape labels

A shape label sat in one place. The user asked to drag a label or keep it fixed, with a preference for new shapes. The label is a normal text node in the group of its shape, so a shape and its label act as one object until the user selects the label alone. [#180 Movable shape labels](https://github.com/victoryforphil/vic-jam/issues/180). Evidence: [moved and centered labels](verification/movable-labels.png).

### 2026-12-22 · F28 two-pane Settings and code indent

The code editor's Tab moved too far. The user asked for a default of 2 spaces that can change in Settings, and for a clean Settings dialog with large category buttons on the left and one category's options on the right. The indent width is a device preference and never rewrites source. Direct links still open the matching pane. [#211 Two-pane Settings](https://github.com/victoryforphil/vic-jam/issues/211). Evidence: [wide](verification/settings.png) and [phone width](verification/settings-narrow.png).

### 2026-12-22 · F29 tools always above the dock

F26 keeps tools next to the selection. The user also wants the choice of a constant second row just above the drawing dock, for items, connectors and label editing. Near the selection stays the default. The row still leaves with the selection. [#212 Selection tool placement](https://github.com/victoryforphil/vic-jam/issues/212). Evidence: [both choices](verification/selection-tools-dock.png).

### 2026-12-22 · F30 build history reads like git log

The numbered list in About left out merges and hashes. The user asked for a compact table, **Hash** and **Commit message**, with the latest 25 commits in `git log` order. Merges are included and the built revision is first. This replaces the title list from #207. [#217 Build history](https://github.com/victoryforphil/vic-jam/issues/217). Evidence: [About pane](verification/settings.png).

### 2026-12-22 · F31 gallery previews

The hosted gallery showed Preview unavailable, and the user asked for Gallery by default. Documents now opens as a gallery unless the browser profile chose List. The preview renderer was a separate file that a deploy removed, so an open tab lost every preview. It now ships with the app. [#213 Gallery default and previews](https://github.com/victoryforphil/vic-jam/issues/213)

The user then asked for a more mature gallery with Settings as the reference. Documents now uses the Settings rail and controls, with Cloud documents and On this device as its two places. The picture is the card, and one line of detail replaces the repeated times. [#228 Gallery polish](https://github.com/victoryforphil/vic-jam/issues/228). Evidence: [gallery](verification/documents-gallery-light.png), [full page in Dark](verification/documents-direct-dark.png) and [narrow](verification/documents-gallery-narrow.png).

### 2026-12-22 · F32 connector ends along a side

A connector could attach only to the middle of a side. The user asked for quarter anchors around boxes and shapes, and for fine-tuning of the place where a line meets a box, a section or another shape. The stops appear only while a connector is aimed, and the middle stays the strongest stop. [#214 Quarter anchors](https://github.com/victoryforphil/vic-jam/issues/214). Evidence: [stops while drawing](verification/quarter-anchors.png) and [a free place in Dark](verification/quarter-anchors-dark.png).

### 2026-12-22 · F33 tables are easy to pick up

The user found it hard to move a table on the canvas. Table and Sheet need a clear, generous place to drag, also with hidden controls or on a narrow panel, and a single drag must move a panel that is not selected. Cell ranges, editing, scrolling, resizing and header controls keep working. [#219 Table dragging](https://github.com/victoryforphil/vic-jam/issues/219). Evidence: [grip on a clean table and a small sheet](verification/table-move.png).

### 2026-12-22 · F34 see two of me

The user wants multiplayer that shows two of them, such as the desktop app and a browser under one account, with saved changes on both sides. They asked for polished floating pointers and people in the spirit of FigJam and BlockNote. [#240 Session presence](https://github.com/victoryforphil/vic-jam/issues/240). Evidence: [two windows](verification/presence.gif), [people](verification/presence-people.png) and [narrow](verification/presence-narrow.png).

The user chose the names: California state and national parks, landmarks and recreation areas by default, such as Point Reyes, Joshua Tree and Mount Diablo, not a generic guest or an animal. People can rename themselves from the people list. A name stays with the browser profile, never shows an account email, and never decides who is the same person. The device badge stays beside duplicate names. The list has 105 places.

### 2026-12-22 · F35 pinned conversations

The user wants pinned conversations with a compact list, in the spirit of FigJam comments and BlockNote threads. They asked for strong detail, no awkward toolbars and nothing in the way of the canvas or the notes editor. The entry point is one quiet button beside the people, plus the **C** key. A card opens only for the chosen pin. Comments stay out of the drawing, its history and its exports. [#245 Pinned conversations](https://github.com/victoryforphil/vic-jam/issues/245). Evidence: [conversation](verification/comments-thread.png), [list](verification/comments-inbox.png), [desktop in Dark](verification/comments-dark.png) and [narrow](verification/comments-narrow.png).

## 2026-12-23 · Agent handoff

Let me connect an agent from Settings on a cloud drawing, copy the setup and a reusable prompt, and let the connector handle sign-in. Teach the agent the canvas, graph, portable format and safe edits through a shareable skill. Show recent MCP activity alongside human collaborators. A signed-in drawing URL should work with explicit permission without separately publishing the drawing. Tracked in #298, #299, #300 and #301.
