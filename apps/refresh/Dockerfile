# Build from the repository root: docker build -f apps/refresh/Dockerfile -t evehauler-refresh .
FROM node:26-alpine

RUN apk add --no-cache bzip2

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/trading/package.json packages/trading/
COPY apps/refresh/package.json apps/refresh/
RUN npm ci --omit=dev --workspace apps/refresh --no-audit --no-fund && npm cache clean --force
COPY packages/trading/src packages/trading/src
COPY apps/refresh/src apps/refresh/src

RUN mkdir /data && chown node:node /data
VOLUME /data
ENV NODE_ENV=production DATA_DIR=/data
USER node
# Node runs directly, so it receives the stop signal and can finish a write.
CMD ["node", "apps/refresh/src/main.ts"]
