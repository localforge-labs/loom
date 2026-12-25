FROM node:22-bookworm-slim AS ui-build

WORKDIR /work/ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY ui/ ./
RUN npm run build

FROM rust:1-bookworm AS crewbot-build

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        libayatana-appindicator3-dev \
        librsvg2-dev \
        libssl-dev \
        libwebkit2gtk-4.1-dev \
        libxdo-dev \
        pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /work
COPY Cargo.toml Cargo.lock build.rs BUILD_NUMBER tauri.conf.json ./
COPY gen/ ./gen/
COPY icons/ ./icons/
COPY permissions/ ./permissions/
COPY src/ ./src/
COPY --from=ui-build /work/ui/dist ./ui/dist
RUN cargo build --release --locked

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        libayatana-appindicator3-1 \
        libgtk-3-0 \
        librsvg2-2 \
        libwebkit2gtk-4.1-0 \
        libxdo3 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --home-dir /home/crewbot --uid 10001 crewbot \
    && mkdir -p /config /data \
    && chown -R crewbot:crewbot /config /data

COPY --from=crewbot-build /work/target/release/crewbot /usr/local/bin/crewbot

ENV HOME=/home/crewbot \
    XDG_CONFIG_HOME=/config \
    XDG_DATA_HOME=/data

USER crewbot
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
    CMD curl --fail --silent http://127.0.0.1:8787/healthz || exit 1

ENTRYPOINT ["crewbot", "serve"]
