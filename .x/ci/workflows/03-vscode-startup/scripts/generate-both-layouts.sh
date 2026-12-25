#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-vscode-startup/scripts/generate-both-layouts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
for layout in root nested; do
  node language_tools/editors/vscode/test/run-startup-latency.ts generate --root "$RUNNER_TEMP/ws-$layout" \
    --layout "$layout" --sfcs 20 --noise 50 --node-modules 20
  test -f "$RUNNER_TEMP/ws-$layout/$(cat "$RUNNER_TEMP/ws-$layout/bench-target.txt")"
done
test -f "$RUNNER_TEMP/ws-root/tsconfig.json" && test ! -f "$RUNNER_TEMP/ws-nested/tsconfig.json"
node --check language_tools/editors/vscode/test/suite/startup-latency.cjs
