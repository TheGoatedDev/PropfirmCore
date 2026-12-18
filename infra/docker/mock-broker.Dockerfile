FROM node:24-alpine
RUN corepack enable && corepack prepare pnpm@11.24.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
COPY apps/mock-broker ./apps/mock-broker
RUN pnpm install --frozen-lockfile
WORKDIR /app/apps/mock-broker
ENV NODE_ENV=production
EXPOSE 4000
CMD ["pnpm", "exec", "tsx", "src/main.ts"]
