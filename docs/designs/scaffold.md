---
title: Vic Jam scaffold
tags: [tauri, web, setup]
status: active
---
# Vic Jam scaffold

## Context

On 2026-12-21 the local checkout and [Vic Jam main](https://github.com/victoryforphil/vic-jam/commit/ba32e87847b870c01a2ea0d126af2943eba4a1ea) agreed. The initial tree held a project description and GPLv3 license. The starting point is the Git archive of [tauri-web-template at 7011de6](https://github.com/victoryforphil/tauri-web-template/tree/7011de63bdb87060c3acf741ed12d41cc2f4ac6f). The project README retains the original purpose and incorporates the run instructions. LICENSE is unchanged.

## Architecture

One React/Vite build runs in a Tauri WebView or browser. The sample reads synthetic signals via Tauri IPC or an Axum gateway backed by the same Rust library. The template's agent skills, CI, two lockfiles, Instrument UI source, demo icons, and demo styling came with it. Private starter mocks and historical captures are excluded. See [FigJam evidence](../learning/figjam/README.md) for the product study.

## Interfaces

See [run instructions](../../README.md). The app and workspace use `vic-jam`, display Vic Jam and isolate layout and preferences under `vic-jam:`. The provisional native ID is `com.victoryforphil.vicjam`. Compose uses `VIC_JAM_PORT`, default 8787. The demo HTTP service is local and unauthenticated. No production endpoint, credentials or Worker bindings are configured.

## Trade-offs

Keep the sample working until a board can replace it in both shells. No custom brand assets were supplied. Confirm native identifier and icons before distribution. The source template is private and had no detected top-level license. The target repository is public. Only the requested reusable scaffold and sanitized project instructions are included. The source history, historical screenshots and private reference material are excluded.

## Current Status

Passed locally on Linux, 2026-12-21.

| Check | Result |
| --- | --- |
| `npm --prefix app ci`, `npm --prefix app test`, `npm --prefix app run build` | Clean install, six tests passed, TypeScript and Vite passed with Node 22.23.2. The Docker build uses Node 24. |
| `cargo fmt --all -- --check`, `cargo test --locked --workspace` | Rust 1.95.0 compiled all targets. The starter has zero Rust test cases. |
| `npm --prefix app run tauri -- build --debug --no-bundle` | Built the Linux binary at `target/debug/vic-jam`. Native runtime, signing and macOS bundling remain unverified. |
| `docker compose config --quiet`, `docker compose -p vic-jam-29f6 up --build --wait`, `node scripts/check-gateway.mjs` | Healthy. Checked the built scripts, CSP, health, sample shape, cache headers and unknown-route 404. Stopped this Compose project after testing. |
| Chrome via loopback | Vic Jam title and online HTTP gateway, pause at 0 Hz, manual refresh control, resume at 1 Hz, and online narrow status at 390 px. |

Future work starts in the [visual RFC plan](visual-rfc.md).
