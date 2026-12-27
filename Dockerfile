# Stage 1: Build the React + Vite SPA on the native host platform
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

# Install dependencies with BuildKit cache (repo uses bun.lock without package-lock.json)
COPY package.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm install --no-audit --no-fund --legacy-peer-deps --loglevel=error && \
    npm install --no-audit --no-fund --legacy-peer-deps --no-save --loglevel=error react-is@^19.0.0

# Copy app source and build static assets
COPY . .
RUN npm run build

# Stage 2: Minimal static file server using nginx alpine-slim
FROM nginx:1.27-alpine-slim AS runtime

LABEL org.opencontainers.image.source="https://github.com/rentricha/turi-tukan" \
      org.opencontainers.image.description="TURI TUKAN - Satu Hari Satu Kebaikan"

# Listen on 3000 by default (matches local dev and auto-adapts to Cloud Run PORT)
ENV PORT=3000
# Only substitute ${PORT} so Nginx variables like $uri remain untouched
ENV NGINX_ENVSUBST_FILTER=^PORT$

RUN rm -rf /etc/nginx/conf.d/default.conf /usr/share/nginx/html/*

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
