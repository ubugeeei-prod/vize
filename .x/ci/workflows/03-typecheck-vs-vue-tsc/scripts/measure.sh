#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-vs-vue-tsc/scripts/measure.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/benchmarks/scripts/typecheck-vs-vue-tsc-frozen.ts --source-root "$RUNNER_TEMP/comparative/source" --binary "$RUNNER_TEMP/comparative/vize" --provider "$RUNNER_TEMP/comparative/provider" --out "$RUNNER_TEMP/comparative/observations"
cat "$RUNNER_TEMP/comparative/observations/summary.md" >> "$GITHUB_STEP_SUMMARY"
