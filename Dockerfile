# Stage 1: Build the React + Vite SPA
FROM node:22-alpine AS builder

WORKDIR /app

# Install dependencies (this repo uses bun.lock without package-lock.json)
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy project source and public Firebase config, then build static assets
COPY . .
RUN npm run build

# Stage 2: Serve static files with Nginx
FROM nginx:1.27-alpine AS runtime

# Listen on 3000 by default (matches local dev and auto-adapts to Cloud Run PORT)
ENV PORT=3000
# Only substitute ${PORT} so Nginx variables like $uri remain untouched
ENV NGINX_ENVSUBST_FILTER=^PORT$

RUN rm -f /etc/nginx/conf.d/default.conf

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
