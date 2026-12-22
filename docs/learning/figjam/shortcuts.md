# FigJam muscle memory

Captured 2026-12-21 in Chrome. [Field notes](README.md) describe the sample. **Used** means exercised on the scratch board. **Listed** means visible in the editor or linked official guide. **Proposed** identifies a Vic Jam choice. No macOS or native shortcut parity test was run during research.

![FigJam toolbar above its keyboard reference](18-tools.jpg)

## Positions

[Observed toolbar](14-toolbar.jpg), left to right at bottom center on the scratch board: Select, Hand, Marker, Sticky note, Shapes and connectors, Text, Section, Table, Stamp, Comment, Actions, More. Shapes opened a searchable left sidebar. Selection formatting floated above the object. Share was upper right and help/zoom lower right. The [editor overview](https://help.figma.com/hc/en-us/articles/15300412458647-Explore-FigJam-files) supplies broader context. Tool availability may vary by plan and layout.

**Proposed for Vic Jam** — Preserve relative order among implemented tools. Put the box shortcut and symbols with Shapes, edge styles on the selection, Share upper right and link/PNG actions on the section. Open notes on the right, with Markdown export in that sidebar. Keep the bottom strip clear of workshop tools. Preserve keyboard focus on the pressed control when dismissing a popover.

| Interaction | FigJam evidence | Vic Jam target or exception |
| --- | --- | --- |
| Select / pan | [V listed](18-tools.jpg), [Space + drag listed](19-view.jpg) | Match. Also expose a hand tool. Do not consume spaces while typing. |
| Square / ellipse | [R used](01-box.jpg), [O documented](https://www.figma.com/figjam/how-to-use-figjam-to-make-diagrams/) | Click to place, drag to size, type immediately. |
| Edit / extend | [Enter listed](21-advanced-keys.jpg), [Ctrl+Enter used](25-quick-key.jpg), [Cmd+Return documented](https://help.figma.com/hc/en-us/articles/1500004291601-Build-faster-with-quick-create-in-FigJam) | Keep text focus through creation. Tab remains available for accessible traversal. |
| Connector / line | [X and L listed](18-tools.jpg), [Shift+L alternate documented](https://help.figma.com/hc/en-us/articles/1500004414542-Create-diagrams-and-flows-with-connectors-in-FigJam) | X bent, L straight, Escape cancels. Double-click edits label as [observed](06-edge-label.jpg). |
| Text / section | [T listed](18-tools.jpg), [Shift+S used](12-section.jpg) | Keep S available for sticky notes. Avoid Ctrl+S wrap from the observed menu because browsers use Save. |
| Comment | [C used](24-comment.jpg) | Reserve for Stage 3, independent of authored notes. |
| View | [Shift+1 fit, Shift+2 selection, Ctrl +/−/0 listed](19-view.jpg) | Match fit keys. Preserve browser page zoom when needed and expose visible controls. |
| Edit | [Ctrl+C/X/V, Ctrl+Z/Y listed](20-edit.jpg), paste and undo used | Check Cmd variants on Mac and Cmd+Shift+Z for redo. Scope to focused canvas. |
| Image and files | [Ctrl+Shift+K listed](18-tools.jpg), [Ctrl+Shift+C PNG and Ctrl+Shift+E export listed](15-section-menu.jpg) | Browser developer tools can capture these. Provide visible copy/export, Save/Open commands and permission fallbacks. |
| Help | Ctrl+Shift+? opened [Tools](18-tools.jpg). [Generic layout](22-layout.jpg) active. | Expose shortcut help, test international layouts. |
| Other listed tools | [M, S, Shift+T, E and Alt+2](18-tools.jpg) | Reference only. Browser tab switching may own Alt+number. |

Test toolbar order with a keyboard, IME composition, repeated creation, escape back to canvas and command routing in sidebars. The session showed mixed platform glyphs. Do not infer native support from menu labels.
