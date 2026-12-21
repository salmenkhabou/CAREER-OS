FROM node:24-bookworm-slim AS deps
WORKDIR /service
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY api/package.json ./api/
COPY web/package.json ./web/
RUN npm ci --no-fund --no-audit

FROM deps AS backend-build
COPY api ./api
RUN npm run generate && npm run build -w api

FROM backend-build AS migrations
USER node
CMD ["npm","run","migrate"]

FROM deps AS frontend-build
ARG INTERNAL_API_URL=http://api:4000
COPY web ./web
RUN npm run build -w web

FROM deps AS runtime
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund
ENV NODE_ENV=production

FROM runtime AS api
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils util-linux && rm -rf /var/lib/apt/lists/*
COPY --from=backend-build /service/api/dist ./api/dist
ENV API_HOST=0.0.0.0 API_PORT=4000
USER node
CMD ["node","api/dist/main.js"]

FROM runtime AS web
COPY --from=frontend-build --chown=node:node /service/web/.next ./web/.next
COPY web/next.config.mjs ./web/
ENV INTERNAL_API_URL=http://api:4000
USER node
CMD ["node","node_modules/next/dist/bin/next","start","web","-H","0.0.0.0"]
