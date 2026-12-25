#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-criterion/scripts/compare-legacy-off-vs-on.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/benchmarks/scripts/dialect-guard.ts \
  --input .x/benchmarks/scripts/__in__ \
  --off-bin target/off/ci-opt/vize \
  --on-bin target/on/ci-opt/vize \
  --out-dir "$GITHUB_WORKSPACE/dialect-guard-out" \
  --threshold "$DIALECT_GUARD_THRESHOLD_PERCENT"
