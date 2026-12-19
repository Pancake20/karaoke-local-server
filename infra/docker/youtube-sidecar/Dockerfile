# YouTube search sidecar — internal Compose service (built from repo root context)
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY youtube-sidecar/package.json youtube-sidecar/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY youtube-sidecar/src ./src

USER node
ENV PORT=8080
EXPOSE 8080

CMD ["node", "src/index.mjs"]
