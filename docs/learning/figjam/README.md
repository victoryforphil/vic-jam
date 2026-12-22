# FigJam field notes

**2026-12-21 · Chrome · FigJam web · Free plan · Generic keyboard layout**

The most useful interaction was the difference between **click** and **drag** on a shape handle. A click immediately extended the diagram and focused the new label. Dragging to empty canvas offered a choice of destination shape. The decision to change shape came after placing the arrow.

[Human Requests](../../human-requests.md) · [Shortcut and toolbar map](shortcuts.md) · [Plan and issues](../../designs/visual-rfc.md)

## Capture provenance

All 28 JPEGs linked here are direct, region-only browser screenshots from the same separate scratch draft opened via [figjam.new](https://figjam.new/) on the date above. The available Chrome tab had existing selections, so the study used a new blank board. The fixture is synthetic. No original board content, browser chrome, account details, collaborator identities, board keys or private links are included. No access changes, invitations or posted comments. Source URLs below identify public documentation. The private draft URL is intentionally omitted. These are research references, not product artwork.

The steps below describe this session. Frames are individual states, not timings. Reproduce them on a fresh board using the actions in the tables. The starter's screenshots elsewhere in docs come from a different app.

## 1. Author a path

![New connected box with the text field ready](02-connected.jpg)

| Capture | Action and visible result |
| --- | --- |
| [01 · Box](01-box.jpg) | Pressed R, clicked, typed Gateway. The square showed four side handles and a formatting strip above. |
| [02a · Tab](02-tab.jpg) | Tab left Gateway highlighted in this editing state. No adjacent shape appeared. Do not infer a universal Tab binding. |
| [02b · Right handle](02-connected.jpg) | Clicked the right dot. A same-size neighbor had a directed edge and an active Add text field. |
| [03 · Selected node](03-selected.jpg) | Typed Worker and pressed Escape. Corner controls and midpoint dots remained distinct. |
| [04 · Empty endpoint](04-endpoint-picker.jpg) | Dragged the lower dot into blank space. A bent path, destination preview and compact picker appeared at the release point. |
| [05 · Decision](05-decision.jpg) | Chose the diamond, typed Valid? and cleared selection. The incoming arrow now points to its top. |
| [06 · Line label](06-edge-label.jpg) | Double-clicked the horizontal arrow and typed POST. Editing took place on the line between endpoint rings. |
| [07 · Move](07-reroute.jpg) | Moved Gateway up and left. The line bent, stayed attached and made space for POST on its new path. |
| [25 · Keyboard](25-quick-key.jpg) | In a separate clear area, pressed Ctrl+Enter while editing Queue. A connected box opened to the right with Add text active. |
| [26 · Overview](26-overview.jpg) | Typed Consumer and zoomed out. The additional chain sits outside the RFC. A separate Queue test box remains inside. |

![A drag to empty canvas brings up the endpoint picker](04-endpoint-picker.jpg)

One earlier rapid keyboard attempt with the shortcut overlay present showed a loop and overlapping boxes. The isolated test above succeeded. The session did not establish the cause. A useful regression case is repeated creation while an overlay closes.

## 2. Find a symbol

| [08 · Basic and flowchart](08-palette.jpg) | [09 · Advanced](09-advanced.jpg) | [10 · AWS](10-aws.jpg) | [11 · Search](11-search.jpg) |
| --- | --- | --- | --- |
| ![Shape categories](08-palette.jpg) | ![Advanced symbols](09-advanced.jpg) | ![AWS preview](10-aws.jpg) | ![Server results](11-search.jpg) |

Clicked Shapes and connectors in the bottom toolbar, scrolled the left panel, opened AWS, went back and searched for **server**. Connections precede basic geometry and flowchart symbols. Advanced entries included abstract concepts such as authentication, activity and payment alongside compute, database, server and storage. The same query grouped generic and vendor matches. The sidebar also listed Azure, Cisco, Google Cloud and Kubernetes. Advanced and AWS panes displayed an upgrade notice. Browsing and search were observed. Insertion of locked items was not tested.

## 3. Organize, share and review

| Capture | Action and visible result |
| --- | --- |
| [12 · Enclose](12-section.jpg) | Shift+S and drag around the path. Renamed the outer section RFC • Request path. The title is above its top-left boundary. |
| [13 · Nest and move](13-nested.jpg) | Drew Validation inside the outer section and moved it by its title. Worker and Valid? moved together. Gateway stayed outside the child and its POST arrow crossed the boundary. The child title sits inside. |
| [15 · Context menu](15-section-menu.jpg) | Right-clicked the inner section title. Copy link to section, Copy as PNG and Export selection were adjacent. A multi-object selection had different actions. |
| [23 · Share](23-share.jpg) | With Validation selected, Share named the target and offered Copy link. The draft needed a move before inviting editors. No invitations or permission changes were attempted. |
| [27 · Direct open](27-link-target.jpg) | Copied the section link from the context menu. It contained a node target. Opening it in the same session centered and selected Validation with some surrounding context visible. |
| [24 · Composer](24-comment.jpg) | Pressed C and clicked on the drawing. An inline comment input appeared. Canceled without posting. The narrow crop excludes identity UI. |

![Section selection with a crossing connector and contained decision](13-nested.jpg)

A destination inside a board does not establish who can read that board. Recipient authorization, link revocation, editing across accounts and thread lifecycle require separate tests.

## 4. Export and paste

| Capture | Action and visible result |
| --- | --- |
| [16 · Export selection](16-export.jpg) | Selection only and solid background were selected. PNG, JPG and PDF appeared. CSV was disabled. No SVG choice appeared in this dialog. No file download was tested. |
| [17 · Paste back](17-paste.jpg) | Used Copy as PNG on Validation, verified an image/png clipboard type, pasted with Ctrl+V and moved the result. A single image with crop and alt-text controls sat beside the editable source. It contained the child title and internal path. The external POST edge and Gateway were absent from the copy. |

![A pasted section bitmap beside its editable source](17-paste.jpg)

## 5. Controls

[14 · Bottom toolbar](14-toolbar.jpg) and the in-app shortcut panels for [18 · Tools](18-tools.jpg), [19 · View](19-view.jpg), [20 · Edit](20-edit.jpg), [21 · Advanced](21-advanced-keys.jpg) and [22 · Layout](22-layout.jpg) support the [mapping](shortcuts.md). The keyboard panel lists bindings that were not all executed.

## Feature inventory

The middle column gives the evidence level. The right column is the Vic Jam interpretation.

| Capability | FigJam evidence | Vic Jam scope |
| --- | --- | --- |
| Shape chains, edge creation, labeling, reroute | Observed above. [Quick create](https://help.figma.com/hc/en-us/articles/1500004291601-Build-faster-with-quick-create-in-FigJam) and [connector guidance](https://help.figma.com/hc/en-us/articles/1500004414542-Create-diagrams-and-flows-with-connectors-in-FigJam) also describe creation and endpoint changes. | Core. Prioritize uninterrupted typing, snap feedback and predictable undo. |
| Shape breadth | Observed categories and search. [Figma shapes guide](https://help.figma.com/hc/en-us/articles/1500004414382-Visualize-information-using-shapes-with-text) covers shape selection. | Core. Use assets with appropriate rights. No requirement to duplicate catalog size or plan gating. |
| Sections and links | Observed nested motion and same-session target. [Section guide](https://help.figma.com/hc/en-us/articles/4939765379351-Organize-your-FigJam-board-with-sections) covers organization. | Core. Preserve IDs across moves and renames. |
| Images and references | PNG round trip observed. [Link preview documentation](https://help.figma.com/hc/en-us/articles/4414079911575-Add-link-previews-in-FigJam) describes static metadata cards and interactive embeds. URL paste was not exercised on a live board. | Core image paste and static URL cards. Interactive embeds optional later. |
| Sharing, presence and threads | Selection sharing and composer observed. [Collaboration guide](https://www.figma.com/best-practices/collaborating-in-figjam/) and [comments guide](https://help.figma.com/hc/en-us/articles/1500004290941-Comments-in-FigJam) supply context for multi-user work and replies. | Sharing first, live editing next, threads third. Anchoring behavior is a proposal. |
| PNG, SVG, data and agents | Observed PNG. No general SVG or graph export verified. [Figma describes agent read/write and diagrams via MCP](https://www.figma.com/blog/figjam-your-coding-agents-whiteboard/). No agent invocation tested. | Require independent SVG, semantic data and agent workflows. Interface choice remains open. |
| Per-section notes and repo export | No equivalent was established in this study. | Explicit Vic Jam workflow. Keep author notes separate from review threads. |
| Other tools | [FigJam overview](https://help.figma.com/hc/en-us/articles/15300412458647-Explore-FigJam-files) and toolbar show drawing, stickies, tables, stamps and other tools. | No assumed parity for these tools, templates, AI, widgets or mind maps. Timers, stand-ups and similar facilitation are excluded. |

### Gaps to revisit

Use consented test identities to check actual viewer access, loss of access while connected and replies after a target moves. Test external clipboard providers and unsupported URLs on each client. Verify macOS and non-US shortcuts, assistive input, touch and performance with large boards. No private board sampling, paid feature trial or performance measurement informed these conclusions.

### Typography reference

[Figma’s text guide](https://help.figma.com/hc/en-us/articles/1500004291281-Create-text-and-links-in-FigJam) documents four choices, Simple, Bookish, Technical and Scribbled, and five preset sizes of 16, 24, 40, 64 and 96 px plus custom sizes. These are documentation findings. The scratch captures show formatting strips but do not establish the entire typeface menu, exact font files or availability on every object. FigJam notes limits on Japanese text. Vic Jam uses redistributable equivalents with local glyph fallback.
