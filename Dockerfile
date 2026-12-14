# ── Stage 1: build TypeScript ──────────────────────────────────────────────
FROM node:22-alpine AS builder

WORKDIR /app

# Install all deps (including devDependencies for the TypeScript compiler)
COPY package*.json ./
RUN npm ci

# Copy source and compile
COPY tsconfig*.json ./
COPY src/ ./src/
COPY scripts/ ./scripts/
COPY fixtures/ ./fixtures/
RUN npm run build

# ── Stage 2: production image ───────────────────────────────────────────────
FROM node:22-alpine AS runner

WORKDIR /app

# Production deps only (express + better-sqlite3)
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled JS + static game files
COPY --from=builder /app/dist ./dist
COPY server.js       ./
COPY index.html      ./
COPY style.css       ./
COPY game-local.js   ./

# better-sqlite3 needs write access for the DB file
# Keep the DB in a volume so scores survive container restarts
VOLUME ["/app/data"]
ENV DB_PATH=/app/data/scores.db

EXPOSE 3000

CMD ["node", "server.js"]
