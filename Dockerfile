# ---- Build stage ----
FROM node:20-slim AS build
WORKDIR /app

# 依存インストール（lockfile通りに）
COPY package.json package-lock.json ./
RUN npm ci

# ソースをビルド
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- Runtime stage ----
FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

# 本番依存のみ
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ビルド成果物と静的ファイル
COPY --from=build /app/dist ./dist
COPY public ./public

# Cloud Run は $PORT（既定8080）を注入する。アプリは process.env.PORT を参照する。
EXPOSE 8080
CMD ["node", "dist/index.js"]
