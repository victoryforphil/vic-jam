---
name: bridge-contract
description: Change the Rust bridge model, the Tauri and HTTP adapters, or the React snapshot decoder.
---

# Bridge contract

The contract lives in `crates/bridge-core/src/lib.rs`. The desktop command and HTTP handler delegate to it. `app/src/bridge.ts` picks a transport once per call and validates both transport results using the same decoder.

When changing data or adding an operation, keep domain behavior in the core. Change both entry points and the frontend types with it. Preserve version 1 for additive changes that old clients can consume. Bump `SCHEMA_VERSION` and update the decoder when field meaning, type, or required fields change. Preserve the camel-case wire contract. Track state separately from transport errors.

Run `cargo test --locked -p bridge-core -p gateway`, `npm --prefix app run check`, and `node scripts/check-gateway.mjs` against a running gateway after updating its contract assertions. Open the native workspace and confirm the transport label reads **Tauri IPC** and the same fields render there.
