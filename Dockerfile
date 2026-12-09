# 依赖安装与脚本执行用 bun；运行时仍是 Node（后端依赖内置的 node:sqlite，bun 不支持）。

# ---- build ----
# 构建产物（dist/web）与架构无关，固定在构建机的原生架构上跑，
# 多架构发布时只有 runtime 阶段的生产依赖安装需要走 QEMU。
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY --from=oven/bun:1-alpine /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN bun run build

# ---- prod deps ----
# 生产依赖在 bun 镜像里装好再拷过去：bun 不进最终镜像，也不需要 BuildKit 的 RUN --mount。
# 与 runtime 同为 alpine（musl），tsx 依赖的 esbuild 原生包可以直接复用。
FROM oven/bun:1-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# ---- runtime ----
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV NODE_OPTIONS="--max-old-space-size=192"
# 代码默认 HOST=127.0.0.1、DATABASE_PATH=./data/radar.db，那是给源码运行用的；
# 容器里要监听所有网卡才能被 -p 映射到，库也要落在 VOLUME /data 里，否则删容器就丢数据。
# compose 里同名变量照常覆盖这里。
ENV HOST=0.0.0.0
ENV DATABASE_PATH=/data/radar.db
# curl + ca-certificates：部分源的 Cloudflare 对 Node undici TLS 指纹返回 403，
# RSS/直连采集通过 curl 拿 200，可显著减少对 FlareSolverr 的依赖。
RUN apk add --no-cache curl ca-certificates
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
# 前端与后端共用的分类口径（src/shared）必须在运行时可见，否则 node 直接 ERR_MODULE_NOT_FOUND
COPY src/shared ./src/shared
COPY tsconfig.json ./
RUN mkdir -p /data
EXPOSE 8788
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8788/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--no-warnings", "src/server/index.ts"]
