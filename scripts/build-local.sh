#!/usr/bin/env bash
# 在本机构建 Docker 镜像（freebie-radar-plus:local）。
#
# Dockerfile 第一行用了 --platform=$BUILDPLATFORM，这是 buildx / BuildKit 才认的写法（CI 多架构发布要用）。
# 本机 Docker 没装 buildx 时旧构建器会报「failed to parse platform」，这里用去掉该参数的临时副本构建。
#
#   bash scripts/build-local.sh [镜像标签，默认 freebie-radar-plus:local]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
TAG=${1:-freebie-radar-plus:local}
TMP=Dockerfile.local.tmp
trap 'rm -f "$TMP"' EXIT
if docker buildx version >/dev/null 2>&1; then
  docker buildx build --load --build-arg APP_COMMIT="$(git rev-parse --short HEAD)" -t "$TAG" .
else
  sed 's/FROM --platform=\$BUILDPLATFORM /FROM /' Dockerfile > "$TMP"
  docker build -f "$TMP" --build-arg APP_COMMIT="$(git rev-parse --short HEAD)" -t "$TAG" .
fi
echo "built $TAG"
