#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-vue-benchmarks/scripts/replay-the-upstream-corpus-against-the-latest-release.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/benchmarks/scripts/vue-benchmarks-replay.ts \
  --vize-bin "$RUNNER_TEMP/vize-release/node_modules/.bin/vize" \
  --expect .x/benchmarks/scripts/vue-benchmarks-replay-expect-release.json \
  --json replay-release-results.json
