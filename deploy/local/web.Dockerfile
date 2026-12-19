# Local site web runtime: webapp statis Tablet + Kasir, nginx reverse proxy
# untuk Laravel API, broadcasting auth, dan WebSocket Reverb same-origin.
# Build context: root repo.

FROM node:22-alpine AS frontend

ARG VITE_LOCAL_WS_URL=""
ARG VITE_REVERB_APP_KEY=""
ARG VITE_LOCAL_API_URL=""

WORKDIR /app
COPY frontend/ ./
RUN npm ci --no-audit --no-fund
RUN VITE_LOCAL_API_URL="$VITE_LOCAL_API_URL" \
    VITE_LOCAL_WS_URL="$VITE_LOCAL_WS_URL" \
    VITE_REVERB_APP_KEY="$VITE_REVERB_APP_KEY" \
    npm run build --workspace @karaoke/tablet --workspace @karaoke/cashier

FROM nginx:1.27-alpine

COPY deploy/local/nginx.conf /etc/nginx/conf.d/default.conf
COPY local-server/public /var/www/html/public
COPY --from=frontend /app/apps/tablet/dist /usr/share/nginx/html/tablet
COPY --from=frontend /app/apps/cashier/dist /usr/share/nginx/html/cashier

EXPOSE 80
