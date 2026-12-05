# syntax=docker/dockerfile:1
# One image for the web server, the worker and migrations (docs/DEPLOYMENT.md).
# It is built by GitHub Actions and pulled by the server: a 1 GB VPS cannot run
# `next build`. The runtime stage holds only the standalone Next.js server and
# the esbuild bundles, not the full node_modules.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=1
# Inlined into the build: src/proxy.ts reads it for the cookie mode. The server
# reads its runtime value from .env.production.
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
RUN npm run build && node scripts/bundle-runtime.mjs

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Worker, migrations and bot setup: node dist/<name>.mjs
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle/migrations ./drizzle/migrations
USER node
EXPOSE 3000
CMD ["node", "server.js"]
