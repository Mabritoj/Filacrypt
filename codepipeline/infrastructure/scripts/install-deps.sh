#!/usr/bin/env bash
# Shared install step for the verify and deploy buildspecs: Node 24 (matching the
# Lambda runtime, nodejs24.x), global esbuild for `sam build`, and every npm
# project under webapp/. Run from anywhere; paths are resolved from
# $CODEBUILD_SRC_DIR.
set -euo pipefail

# CodeBuild images manage Node with `n`. Install 24 unless it's already active.
if [[ "$(node -v)" != v24.* ]]; then
  command -v n >/dev/null || npm install -g n
  n 24
  hash -r
fi
echo "node $(node -v), npm $(npm -v)"

# SAM's esbuild builder only installs a function's production dependencies, so
# esbuild itself must be on PATH.
npm install -g esbuild

WEBAPP="$CODEBUILD_SRC_DIR/webapp"

# webapp/ (backend typecheck/test tooling), the layer, every handler that has
# dependencies, the print agents and the website. Folders without a lockfile have no
# dependencies to install.
for dir in "$WEBAPP" "$WEBAPP/layers/common" "$WEBAPP"/handlers/*/ "$WEBAPP/agents" "$WEBAPP/website"; do
  if [[ -f "$dir/package-lock.json" ]]; then
    echo "npm ci in ${dir#"$CODEBUILD_SRC_DIR"/}"
    (cd "$dir" && npm ci --no-audit --no-fund)
  fi
done
