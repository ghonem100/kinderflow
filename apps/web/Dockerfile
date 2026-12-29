# syntax=docker/dockerfile:1
#
# KinderFlow web image — KF-S0-OPS-003 (Blueprint §9, ADR-006, Sprint 0 Guide §7).
#
# Build from the repository root (the app imports workspace packages):
#     docker build -f apps/web/Dockerfile -t kinderflow-web .
#     docker run -p 3001:3001 kinderflow-web
#
# Runs the Next "standalone" server: only the traced runtime files, no
# node_modules install in the final stage. The base is pinned by tag AND
# digest (ADR-006). To move it, change both and say why in the commit message.

ARG NODE_IMAGE=node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /repo
COPY package.json ./
RUN corepack enable && corepack prepare --activate
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
# The web app pulls in several workspace packages (@kf/tokens, @kf/ui,
# @kf/i18n, @kf/contracts, ...). Copy all of packages/ rather than a list
# that silently goes stale whenever the app gains a dependency; .dockerignore
# keeps their node_modules and dist out.
COPY packages packages
COPY configs configs
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@kf/web..." --filter "@kf/config-ts"
COPY tsconfig.json ./
COPY apps/web apps/web
RUN pnpm --filter "@kf/web^..." build && pnpm --filter @kf/web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0
# The server needs node only. The base image's npm, corepack and yarn carry
# their own vulnerable dependencies (trivy HIGH/CRITICAL), so they go.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# Standalone output mirrors the monorepo layout under outputFileTracingRoot.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
COPY --chown=node:node apps/web/docker/healthcheck.mjs ./docker/healthcheck.mjs
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "docker/healthcheck.mjs"]
CMD ["node", "apps/web/server.js"]
