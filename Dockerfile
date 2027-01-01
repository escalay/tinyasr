FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base

FROM base AS dependencies
WORKDIR /app
RUN npm install -g pnpm@12.29.0 --ignore-scripts --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
FROM dependencies AS runtime-deps
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM dependencies AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig*.json ./
COPY brand brand
COPY src src
COPY web web
COPY test test
RUN pnpm typecheck && pnpm test && pnpm build:server

FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production LISTEN_HOST=0.0.0.0
LABEL org.opencontainers.image.title="TinyASR Stack" \
      org.opencontainers.image.source="https://github.com/escalay/tinyasr-stack" \
      org.opencontainers.image.licenses="MIT"
COPY --from=build /app/package.json ./
COPY --from=runtime-deps /app/node_modules node_modules
COPY --from=build /app/dist dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/src/server.js"]
