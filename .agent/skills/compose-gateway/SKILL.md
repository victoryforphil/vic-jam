---
name: compose-gateway
description: Build or change the standalone Rust HTTP gateway, browser serving, Docker image or Compose topology.
---

# Compose gateway

The multi-stage Dockerfile builds React and the Rust gateway. The final image serves static assets and `/api` on one origin. Docker publishes the service on host loopback. A new upstream service should use its Compose service name and internal port, with a health check if the gateway requires it at startup.

Keep `/api/health` a readiness check for the gateway. Retain `no-store` on live API responses and 404 on unknown API GET paths. Test any bind override from the actual container topology.

From the repo root, run `docker compose config --quiet`, `docker compose up --build --wait`, and `node scripts/check-gateway.mjs`. Open the browser and verify that it reports **HTTP gateway**. If the Docker engine is unavailable, build the frontend and test `cargo run --locked -p gateway` directly, then record the missing Compose verification.
