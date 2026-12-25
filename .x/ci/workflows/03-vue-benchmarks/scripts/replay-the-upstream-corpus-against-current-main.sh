#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-vue-benchmarks/scripts/replay-the-upstream-corpus-against-current-main.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/benchmarks/scripts/vue-benchmarks-replay.ts \
  --vize-bin target/ci/vize \
  --expect .x/benchmarks/scripts/vue-benchmarks-replay-expect-main.json \
  --json replay-main-results.json
