#!/usr/bin/env bash
# Everything that must pass before a deploy. The verify stage runs it, and so can
# you, from anywhere, with every npm project under webapp/ installed (see
# install-deps.sh), the SAM CLI and cfn-lint. It reads and builds; it never
# touches AWS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-${AWS_REGION:-us-east-1}}"

backend() {
  set -e
  cd "$ROOT/webapp"
  sam validate --lint
  # sam validate reads only the root template, so these need a linter of their own.
  cfn-lint infrastructure/*.yaml "$ROOT/codepipeline/template.yaml"
  npm run typecheck
  npm test
  npm run build --prefix agents # only the bundles; the images are built when they're deployed
  sam build --parallel
}

website() {
  set -e
  cd "$ROOT/webapp/website"
  npm run lint
  npm run test -- --run
  npm run build # typechecks first
}

# The two share nothing but source files, so they run side by side. Each one's
# output is held back until it's done, to keep them apart in the log.
logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT
backend >"$logs/backend" 2>&1 &
backend_pid=$!
website >"$logs/website" 2>&1 &
website_pid=$!

failed=()
wait "$backend_pid" || failed+=(backend)
echo "===== backend =====" && cat "$logs/backend"
wait "$website_pid" || failed+=(website)
echo "===== website =====" && cat "$logs/website"

if ((${#failed[@]})); then
  echo "FAILED: ${failed[*]}" >&2
  exit 1
fi
echo "Everything passed."
