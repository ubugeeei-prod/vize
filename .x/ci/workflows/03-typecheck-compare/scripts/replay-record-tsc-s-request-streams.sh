#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/replay-record-tsc-s-request-streams.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
node .x/benchmarks/scripts/content-mapper-replay-record.ts \
  --bin replay-bin/cli/base/vize --tsc .x/benchmarks/typecheck-hosts/node_modules/.bin/tsc \
  --corpora "$CORPORA" --work "$RUNNER_TEMP/replay" > "$RUNNER_TEMP/streams.args"
cat "$RUNNER_TEMP/streams.args"
