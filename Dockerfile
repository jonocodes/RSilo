# RSilo's offline server: SQLite plus a local directory, for local use and
# test suites (e.g. rclone's). Not for production; that runs on Cloudflare.
#
#   docker run -d -p 127.0.0.1:8787:8787 -v rsilo-data:/data ghcr.io/jonocodes/rsilo
#   docker exec <container> bun src/scripts/dev-token.ts alice '*:rw'   # prints a bearer token
#
# The server listens on 0.0.0.0 inside the container, which switches the dev
# identity off (see LISTEN_HOST in src/server-offline.ts): /account and /debug
# have no identity source, and storage works with dev-token bearer tokens.
# Publish the port on 127.0.0.1 all the same.

# Pinned by digest so a rebuild gets the same base; Dependabot bumps both.
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645

# Our own OCI labels, or the image inherits bun's: GHCR links the package to the
# repo named in image.source. CI adds revision, version and created per build.
LABEL org.opencontainers.image.source="https://github.com/jonocodes/RSilo" \
      org.opencontainers.image.url="https://github.com/jonocodes/RSilo" \
      org.opencontainers.image.title="rsilo" \
      org.opencontainers.image.description="RSilo offline server (remoteStorage on SQLite and a local directory) for test suites and local use" \
      org.opencontainers.image.licenses="GPL-3.0-only"

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY tsconfig.json ./
COPY drizzle ./drizzle
COPY src ./src

ENV STORAGE_DIR=/data/storage \
    DB_PATH=/data/remotestorage.db \
    PORT=8787 \
    LISTEN_HOST=0.0.0.0
RUN mkdir -p /data && chown bun:bun /data
VOLUME /data
EXPOSE 8787
# The server shuts down cleanly (closing SQLite) on SIGINT
STOPSIGNAL SIGINT
USER bun

CMD ["bun", "src/server-offline.ts"]
