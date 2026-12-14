#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/check/no-resource-ceiling-is-loosened-against-the-base.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
# Resolve the base revision's path so the directory move itself can
# still compare against the pre-move budget registry.
BASE_BUDGET_PATH="$(git ls-tree -r --name-only "${BASE_SHA}" | grep -E '(^|/)plan/budgets[.]toml$')"
test -n "${BASE_BUDGET_PATH}"
git show "${BASE_SHA}:${BASE_BUDGET_PATH}" > "${RUNNER_TEMP}/base-budgets.toml"
rust-script tools/commands/davinci/resource-budgets.rs --ratchet "${RUNNER_TEMP}/base-budgets.toml"
