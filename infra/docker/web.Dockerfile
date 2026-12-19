FROM node:24-alpine AS build
RUN corepack enable && corepack prepare pnpm@11.24.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
COPY apps ./apps
ARG APP
ARG VITE_BASE=/
ENV VITE_BASE=$VITE_BASE
# Shown in the app and sent with analytics; releases pass the tag.
ARG VITE_APP_VERSION=dev
ENV VITE_APP_VERSION=$VITE_APP_VERSION
RUN pnpm install --frozen-lockfile
RUN pnpm --filter "@propfirmcore/${APP}" build

# The TanStack Start server renders the HTML shell with the Firm brand.
# Nitro bundles its dependencies into .output, so nothing else is copied.
FROM node:24-alpine
ARG APP
WORKDIR /app
ENV NODE_ENV=production PORT=3000
# Wide events over OTLP when OTEL_EXPORTER_OTLP_ENDPOINT is set (ADR 0023).
# service.version groups events by deploy:
# --build-arg GIT_SHA=$(git rev-parse HEAD) --build-arg DEPLOY_ENV=production
ARG GIT_SHA=unknown
ARG DEPLOY_ENV=development
ENV OTEL_SERVICE_NAME=propfirmcore-${APP} \
    OTEL_RESOURCE_ATTRIBUTES=service.version=${GIT_SHA},deployment.environment.name=${DEPLOY_ENV}
COPY --from=build --chown=node:node /app/apps/${APP}/.output ./.output
USER node
EXPOSE 3000
CMD ["node", "--require", "./.output/instrumentation.cjs", ".output/server/index.mjs"]
