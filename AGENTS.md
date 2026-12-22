# Vic Jam

The same React build runs in a Tauri WebView and in a browser. The Rust bridge is a library with a typed, read-only demo contract.

Open the skill whose boundary you are changing.

- [Bridge contract](.agent/skills/bridge-contract/SKILL.md) for Rust data, schema changes, or adapters.
- [Tauri desktop](.agent/skills/tauri-desktop/SKILL.md) for native capability, window, and bundle changes.
- [Compose gateway](.agent/skills/compose-gateway/SKILL.md) for browser serving, images, and Compose.
- [Workspace UI](.agent/skills/workspace-ui/SKILL.md) for panels, components, demo behavior, and styling.
- [Design reference](.agent/skills/design-reference/SKILL.md) for visual changes and screenshot evidence.

A bridge response change must cover both transports. CI builds the browser image and macOS app. Keep both lockfiles current.

Read [Product feedback](docs/feedback.md) across generations. Use [Human Requests](docs/human-requests.md) for product scope and the
[visual RFC plan](docs/designs/visual-rfc.md) for issue dependencies.
The board is the default workspace. The retained Signal Deck demo exercises the bridge. FigJam
interaction evidence lives in [field notes](docs/learning/figjam/README.md).

- [Vic Jam delivery loop](.agent/skills/vic-jam-loop/SKILL.md) for ongoing implementation, review and merges.
