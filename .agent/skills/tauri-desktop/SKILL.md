---
name: tauri-desktop
description: Develop, inspect or package the native Tauri desktop app and its in-process Rust bridge.
---

# Tauri desktop

The shell lives in `app/src-tauri`. The window loads Vite in development and embeds the same built frontend for distribution. Its command links the shared Rust bridge into the process. There is no sidecar or listener to supervise.

Add narrowly typed commands to the native shell and register them in `generate_handler!`. Keep transport URL decisions inside `app/src/bridge.ts`. Preserve the packaged CSP and review permission scope if adding a plugin. Build against a fresh JS install so packaged assets cannot depend on a sibling repository.

Use `npm --prefix app run tauri -- dev`. For a local macOS bundle, run `npm --prefix app run tauri -- build --debug --bundles app`. Launch the bundle with the gateway stopped and confirm that samples, pause, and refresh work over Tauri IPC.
