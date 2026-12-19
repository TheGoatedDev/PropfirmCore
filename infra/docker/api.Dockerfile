FROM node:24-alpine
RUN corepack enable && corepack prepare pnpm@11.24.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile
WORKDIR /app/apps/api
ENV ROLE=api
# service.version groups events by deploy (o11y-standards). Pass at build:
# --build-arg GIT_SHA=$(git rev-parse HEAD) --build-arg DEPLOY_ENV=production
ARG GIT_SHA=unknown
ARG DEPLOY_ENV=development
ENV GIT_SHA=${GIT_SHA} \
    OTEL_RESOURCE_ATTRIBUTES=service.version=${GIT_SHA},deployment.environment.name=${DEPLOY_ENV}
CMD ["sh", "-c", "export OTEL_SERVICE_NAME=\"${OTEL_SERVICE_NAME:-propfirmcore-$ROLE}\"; if [ \"$ROLE\" = worker ]; then exec pnpm exec tsx --import ./src/instrumentation.ts src/worker.ts; else exec pnpm exec tsx --import ./src/instrumentation.ts src/main.ts; fi"]
