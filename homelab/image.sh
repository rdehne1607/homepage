#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${SKIP_BUILD:-0} != 1 ]]; then
  pnpm install --frozen-lockfile --ignore-scripts
  NEXT_TELEMETRY_DISABLED=1 pnpm exec next build --webpack
fi
ctx=$(mktemp -d)
trap 'rm -rf -- "$ctx"' EXIT
cp -a .next/standalone/. "$ctx/"
cp -a .next/static "$ctx/.next/"
cp -a public homelab LICENSE "$ctx/"
mkdir -p "$ctx/homelab/node_modules"
cp -aL node_modules/jose "$ctx/homelab/node_modules/jose"
mkdir -p "$ctx/config/logs"
docker build -t "${1:-localhost/homelab/homepage:scim-1}" -f homelab/Dockerfile "$ctx"
