#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/check-planted-diagnostics-in-the-planted-corpora.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/benchmarks/scripts/typecheck-corpus-mutations-run.ts \
  --base "$RUNNER_TEMP/pair-base" \
  --head "$RUNNER_TEMP/pair-head" \
  --work "$RUNNER_TEMP/pair-work" \
  --out "$RUNNER_TEMP/pair-out" \
  --corpora "$CORPORA"
