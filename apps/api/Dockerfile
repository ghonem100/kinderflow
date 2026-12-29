# syntax=docker/dockerfile:1
#
# KinderFlow API image — KF-S0-OPS-003 (Blueprint §9, ADR-006, Sprint 0 Guide §7).
#
# Build from the repository root (the image needs the workspace lockfile and
# @kf/contracts):
#     docker build -f apps/api/Dockerfile -t kinderflow-api .
#
# One image, two processes, chosen by command:
#     docker run kinderflow-api                         # HTTP API (default)
#     docker run kinderflow-api node dist/worker.js     # BullMQ worker
# and a separate target for the pre-deploy migration job (OPS-004):
#     docker build -f apps/api/Dockerfile --target migrate -t kinderflow-api-migrate .
#
# The base is pinned by tag AND digest (ADR-006). To move it, change both and
# say why in the commit message.

ARG NODE_IMAGE=node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

# --- base: node + the pinned pnpm --------------------------------------------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    TURBO_TELEMETRY_DISABLED=1
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /repo
COPY package.json ./
# Activates exactly the pnpm in the root `packageManager` field (R-2).
RUN corepack enable && corepack prepare --activate

# --- build: install, compile, then cut a production-only tree ----------------
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/shared/package.json packages/shared/
COPY configs/ts/package.json configs/ts/
# Manifests first, sources second: a source-only change reuses this layer.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@kf/api..." --filter "@kf/config-ts"
COPY configs/ts configs/ts
COPY tsconfig.json ./
COPY packages/contracts packages/contracts
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter "@kf/api..." build
# `pnpm deploy` copies @kf/api with production dependencies only, with
# workspace packages (@kf/contracts, @kf/shared) materialised rather than symlinked.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @kf/api deploy --prod /out \
 && rm -rf /out/src /out/test /out/scripts /out/tsconfig*.json

# --- migrate: pre-deploy job (prisma migrate deploy + tier-1 seed) -----------
# Keeps the prisma CLI (a devDependency) out of the runtime image. Runs as the
# unprivileged user too; the database role is what grants DDL (kf_migrator).
FROM build AS migrate
WORKDIR /repo/apps/api
# Same reasoning as the runtime stage below: the job needs node and the prisma
# CLI from node_modules, not the base image's npm, corepack or yarn.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm \
      /usr/local/bin/pnpx /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg /pnpm \
      /root/.cache/node/corepack
USER node
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node prisma/seed.mjs"]

# --- runtime -----------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
# The base image bundles npm, corepack and yarn for building. The runtime never
# installs anything, and the bundled npm carries its own vulnerable copies of
# tar, cross-spawn and others that trivy reports as HIGH/CRITICAL. Remove them
# rather than ignore them: code that is not in the image cannot be exploited.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /out /app
COPY --chown=node:node apps/api/docker/healthcheck.mjs /app/docker/healthcheck.mjs
# The official image ships an unprivileged `node` user (uid 1000).
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "docker/healthcheck.mjs"]
CMD ["node", "dist/main.js"]
