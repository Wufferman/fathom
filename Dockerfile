# syntax=docker/dockerfile:1.7
# Multi-stage build. Targets: `server` (API + SPA, default) and `gateway` (QMS connector gateway).
ARG NODE_VERSION=24-bookworm-slim

FROM node:${NODE_VERSION} AS deps
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /src
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
# The packed @atrium/sdk and @atrium/contract (docs/ATRIUM.md).
COPY vendor ./vendor
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/connector-gateway/package.json apps/connector-gateway/
COPY packages ./packages-manifests
COPY modules ./modules-manifests
# keep only package.json files from packages/modules for a cacheable install layer
RUN mkdir packages modules && \
    for d in packages-manifests/*/; do n=$(basename $d); mkdir -p packages/$n && cp $d/package.json packages/$n/; done && \
    for d in modules-manifests/*/; do n=$(basename $d); mkdir -p modules/$n && cp $d/package.json modules/$n/; done && \
    rm -rf packages-manifests modules-manifests
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter @fathom/web run build && \
    pnpm --filter @fathom/server run build && \
    pnpm --filter @fathom/connector-gateway run build
# runtime-only native/driver dependencies (kept external by esbuild)
RUN mkdir -p /out/server && cd /out/server && \
    node -e "const p=require('/src/apps/server/package.json');const keep=['better-sqlite3','@node-rs/argon2','pg','mysql2'];const d={};for(const k of keep)d[k]=p.dependencies[k];require('fs').writeFileSync('package.json',JSON.stringify({name:'fathom-server-runtime',private:true,type:'module',dependencies:d},null,2))" && \
    npm install --omit=dev --no-audit --no-fund && \
    cp -r /src/apps/server/dist ./dist && cp -r /src/apps/web/dist ./public && \
    mkdir -p /out/gateway && cp -r /src/apps/connector-gateway/dist /out/gateway/dist && \
    echo '{"type":"module"}' > /out/gateway/package.json

FROM node:${NODE_VERSION} AS server
LABEL org.opencontainers.image.title="Fathom" org.opencontainers.image.licenses="Apache-2.0"
# Memory: a small young generation (2 MB semi-spaces instead of 16) and two malloc arenas keep a quiet server
# around 90-100 MB instead of peaking 30-40 MB higher; old-space (the real data) is not capped.
ENV NODE_OPTIONS="--max-semi-space-size=2" MALLOC_ARENA_MAX=2
ENV NODE_ENV=production PORT=8080 STATIC_DIR=/app/public DB_URL=sqlite:/data/fathom.db AUTO_MIGRATE=true
WORKDIR /app
RUN groupadd --system --gid 10001 fathom && useradd --system --uid 10001 --gid fathom --home /app fathom && \
    mkdir -p /data && chown fathom:fathom /data
COPY --from=build --chown=fathom:fathom /out/server ./
USER 10001
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

FROM node:${NODE_VERSION} AS gateway
LABEL org.opencontainers.image.title="Fathom connector gateway" org.opencontainers.image.licenses="Apache-2.0"
# Memory: a small young generation (2 MB semi-spaces instead of 16) and two malloc arenas keep a quiet server
# around 90-100 MB instead of peaking 30-40 MB higher; old-space (the real data) is not capped.
ENV NODE_OPTIONS="--max-semi-space-size=2" MALLOC_ARENA_MAX=2
ENV NODE_ENV=production PORT=8090
WORKDIR /app
RUN groupadd --system --gid 10001 fathom && useradd --system --uid 10001 --gid fathom --home /app fathom
COPY --from=build --chown=fathom:fathom /out/gateway ./
USER 10001
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# default target
FROM server
