#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/level-instruction-counts/enforce-pinned-ceilings.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
BASE_ARGS=()
if [[ -f "${RUNNER_TEMP}/base-instruction-budgets.toml" ]]; then
  BASE_ARGS=(--base-budgets "${RUNNER_TEMP}/base-instruction-budgets.toml")
fi
node .x/benchmarks/scripts/instruction-counts.mjs --check \
  --measurement "${RUNNER_TEMP}/instruction-counts/measurement.json" "${BASE_ARGS[@]}"
