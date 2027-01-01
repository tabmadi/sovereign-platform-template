# syntax=docker/dockerfile:1.29
# Node.js builds and runs the app, and Bun only installs the dependencies, per ADR-0110.
ARG NODE_VERSION=26.15.1
ARG BUN_VERSION=1.4.5

FROM oven/bun:${BUN_VERSION}-alpine AS bun

FROM node:${NODE_VERSION}-alpine AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
# Every workspace member's manifest, because `bun install` resolves the workspace list before it installs anything.
# A member in the root package.json that is not in the build context fails the install with `Workspace not found`.
# A new member needs a line here: the root list and this stage are one decision.
COPY apps/admin/package.json apps/admin/
COPY apps/desk/package.json apps/desk/
COPY apps/frontend/package.json apps/frontend/
COPY libs/ts/api-version/package.json libs/ts/api-version/
COPY libs/ts/csp/package.json libs/ts/csp/
COPY libs/ts/id/package.json libs/ts/id/
COPY libs/ts/money/package.json libs/ts/money/
COPY libs/ts/schemas/package.json libs/ts/schemas/
# The generated SDKs are a GLOB member, `libs/ts/sdks/*`, and are committed like every generated artefact. So bun resolves each one and needs its manifest here.
# A list cannot name them, because each new service brings a new SDK. Copying the tree misses the install cache when an SDK changes.
# That is the cheaper failure. The other is `@sdks/<name>@workspace:* failed to resolve`, minutes into an image build.
COPY libs/ts/sdks/ libs/ts/sdks/
COPY test/e2e/package.json test/e2e/
# bunfig.toml sets the hoisted layout of the dev shell and the Nix checks. The filter skips the packages of the e2e suite.
# The packages come from the bun-cache output of the flake, per the egress ADR of tabkit. So the install fetches nothing.
# The mount is gone after this step, so the install copies each file and links none.
RUN --mount=type=bind,from=nix-bun-cache,target=/root/.bun/install/cache,rw bun install --frozen-lockfile --backend=copyfile --filter=frontend
# The install and the build share one stage. A second stage would copy every file of node_modules, and that copy cost more than the install.
# The build context excludes node_modules, per Dockerfile.dockerignore, so a developer's host install cannot hide a missing manifest above.
COPY . .
# Build identity in the bundle, per ADR-0112: next.config inlines NEXT_PUBLIC_SERVICE_VERSION from SERVICE_VERSION at build.
# So the shipped JS and the X-App-Version response header both report the git SHA or release.
ARG SERVICE_VERSION=dev
ENV SERVICE_VERSION=$SERVICE_VERSION
# Optional, and EMPTY by default on purpose. `output: "standalone"` freezes next.config into server.js, so this arg bakes the server-action CSRF allowlist and one env's host into the image.
# That breaks the build-once, promote-by-digest flow, per ADR-0112. If it is unset, the allowlist is empty, and the check uses Origin == Host or X-Forwarded-Host.
# ADR-0304's same-origin layout already meets that check. Pass it only for a build that you pin to one env on purpose.

# The name must be EDGE_PUBLIC_ORIGIN, which next.config.mjs reads. If a build arg does not match that variable, nothing reports it, and the allowlist stays empty.
# The RUNTIME origins for server component fetches are separate. They come from the pod env, in infra/gitops/services/<env>/values/frontend.yaml.
ARG EDGE_PUBLIC_ORIGIN=
ENV EDGE_PUBLIC_ORIGIN=$EDGE_PUBLIC_ORIGIN
# The design build of ADR-0701 sets both to 1. Every other build leaves them empty, so mode.ts fails a build that sets only the first.
ARG NEXT_PUBLIC_FIXTURES=
ARG NEXT_PUBLIC_DESIGN_BUILD=
ENV NEXT_PUBLIC_FIXTURES=$NEXT_PUBLIC_FIXTURES NEXT_PUBLIC_DESIGN_BUILD=$NEXT_PUBLIC_DESIGN_BUILD
# Turbopack keeps its build cache in .next/cache. The mount keeps it in the builder between builds, so a small change compiles only what it touched.
RUN --mount=type=cache,target=/app/apps/frontend/.next/cache cd apps/frontend && node --run build

FROM node:${NODE_VERSION}-alpine AS runtime
# The server runs on node alone. The package managers of the image carry their own dependencies, and a scan finds them.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/frontend/.next/standalone ./
COPY --from=build /app/apps/frontend/.next/static    ./apps/frontend/.next/static
COPY --from=build /app/apps/frontend/public          ./apps/frontend/public
# The image declares its own non-root user, and does not leave it to the chart. The service chart sets runAsUser 65532, so runtime does not change.
# But an image that depends only on its manifest is one `docker run` away from root, and the scanner reports it, per ci-scan misconfig DS-0002.
# `node` is the user of the node image, uid 1000. The root is read-only in the cluster. The chart mounts `.next/cache` as scratch.
USER node
EXPOSE 3000
CMD ["node", "apps/frontend/server.js"]
