# syntax=docker/dockerfile:1.7
# 하나의 Dockerfile, 두 개의 타깃(api / web). docker compose 가 target 으로 골라 빌드한다.

ARG NODE_IMAGE=node:22-alpine

# ───────────── base ─────────────
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@10.33.4
WORKDIR /repo

# ───────────── deps: lockfile 기준 설치 (소스 변경과 분리해 레이어 캐시) ─────────────
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# 워크스페이스 전체의 package.json 이 있어야 --frozen-lockfile 검사를 통과한다 (e2e 는 설치만, 이미지에는 들어가지 않음)
COPY e2e/package.json e2e/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ───────────── api build ─────────────
FROM deps AS api-build
COPY tsconfig.base.json turbo.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm turbo run build --filter=@survey/api
# 운영 의존성만 담은 독립 디렉터리 생성 (workspace 패키지 @survey/shared 는 dist 가 복사됨)
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm deploy --filter=@survey/api --prod --legacy /out/api

# ───────────── api runtime ─────────────
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build --chown=node:node /out/api/node_modules ./node_modules
COPY --from=api-build --chown=node:node /out/api/package.json ./package.json
COPY --from=api-build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=api-build --chown=node:node /repo/apps/api/drizzle ./drizzle
USER node
EXPOSE 4000
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# ───────────── web build ─────────────
FROM deps AS web-build
# rewrites(/api/* → api) 는 빌드 시점에 routes-manifest 에 기록된다
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
COPY tsconfig.base.json turbo.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm turbo run build --filter=@survey/web

# ───────────── web runtime (Next.js standalone) ─────────────
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
