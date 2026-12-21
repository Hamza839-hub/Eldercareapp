# ElderCare API (apps/server) - build from the elder-care-platform folder.
FROM node:22-slim
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

# Install only the server and shared workspaces (skips web and mobile).
RUN npm ci --workspace @eldercare/server --workspace @eldercare/shared --include-workspace-root

ENV NODE_ENV=production \
    PORT=8080 \
    PGDATA=/data/pgdata

EXPOSE 8080
WORKDIR /app/apps/server
CMD ["npx", "tsx", "src/index.ts"]
