# Optional self-hosted compile backend for the Blood Playground.
# Community-made; not affiliated with Anomaly.
#
# Build:  docker build -t blood-playground-backend backend
# Run:    see the README section "Self-hosting the compile backend".
FROM debian:trixie-slim

ARG BLOOD_VERSION=0.0.26
# SHA-256 of blood-0.0.26-linux-x86_64.tar.gz from the official release notes and SHA256SUMS.txt
ARG BLOOD_SHA256=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6

# Blood compiles to WebAssembly with Clang and wasm-ld (Clang 16+).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl clang lld nodejs \
 && rm -rf /var/lib/apt/lists/*

# Download only from the official anomalyco/blood releases and verify the checksum.
RUN curl -fsSL -o /tmp/blood.tar.gz "https://github.com/anomalyco/blood/releases/download/v${BLOOD_VERSION}/blood-${BLOOD_VERSION}-linux-x86_64.tar.gz" \
 && echo "${BLOOD_SHA256}  /tmp/blood.tar.gz" | sha256sum -c - \
 && mkdir -p /opt/blood \
 && tar -xzf /tmp/blood.tar.gz -C /opt/blood \
 && rm /tmp/blood.tar.gz \
 && /opt/blood/blood --version

COPY server.mjs /app/server.mjs

RUN useradd --system --uid 10001 --home-dir /tmp --shell /usr/sbin/nologin sandbox \
 && mkdir -p /work && chown 10001:10001 /work

ENV BLOOD_BIN=/opt/blood/blood \
    WORK_ROOT=/work \
    PORT=8787 \
    NODE_ENV=production

USER 10001:10001
WORKDIR /tmp
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "/app/server.mjs"]
