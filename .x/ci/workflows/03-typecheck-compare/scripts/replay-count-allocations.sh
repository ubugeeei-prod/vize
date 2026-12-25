#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/replay-count-allocations.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
read -ra streams < "$RUNNER_TEMP/streams.args"
node .x/benchmarks/scripts/content-mapper-replay.ts "${streams[@]}" \
  --mapper "base=replay-bin/alloc/base/vize" --mapper "head=replay-bin/alloc/head/vize" \
  --ready --runs 0 --slowest 0 $ALLOW --out "$RUNNER_TEMP/replay-out/alloc" > /dev/null
{ echo "## Allocation counts (--features profiling, one burst)"; echo ""; cat "$RUNNER_TEMP/replay-out/alloc/replay.md"; } >> "$GITHUB_STEP_SUMMARY"
