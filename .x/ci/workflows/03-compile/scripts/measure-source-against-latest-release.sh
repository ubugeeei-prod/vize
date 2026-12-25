#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-compile/scripts/measure-source-against-latest-release.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
node .x/benchmarks/scripts/compile-history.ts \
  --input .x/benchmarks/scripts/__in__ \
  --vue "$PWD/.x/benchmarks/scripts/node_modules/@vue/compiler-sfc" \
  --native "$LATEST_VERSION=$(ls "$RUNNER_TEMP/native/$LATEST_VERSION"/package/*.node)" \
  --native "source-${GITHUB_SHA::10}=$(ls ffi/node/*.node)" \
  --runs 5 --warmups 2 --rounds 2 \
  --out compile-source.md --json compile-source.json
cat compile-source.md >> "$GITHUB_STEP_SUMMARY"
