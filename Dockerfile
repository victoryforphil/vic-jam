FROM node:24-bookworm-slim AS web
WORKDIR /build/app
COPY app/package*.json ./
RUN npm ci
COPY app/ ./
RUN npm run build

FROM rust:1.95-bookworm AS rust
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
COPY app/src-tauri/ app/src-tauri/
RUN cargo build --locked --release -p gateway

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
COPY --from=rust /build/target/release/gateway /usr/local/bin/gateway
COPY --from=web /build/app/dist /srv/web
ENV WEB_ROOT=/srv/web BRIDGE_BIND=0.0.0.0:8787
EXPOSE 8787
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/gateway"]
