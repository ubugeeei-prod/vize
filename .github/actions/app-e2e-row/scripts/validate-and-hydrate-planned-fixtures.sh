#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/app-e2e-row/scripts/validate-and-hydrate-planned-fixtures.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
planner=(node tools/ci/commands/github/app-e2e-plan.ts --profile "$PLAN_PROFILE" --suite "$PLAN_SUITE" --shard "$PLAN_SHARD")
test "$("${planner[@]}" --field task)" = "$PLANNED_TASK"
test "$("${planner[@]}" --field timeout)" = "$PLANNED_TIMEOUT"
test "$("${planner[@]}" --field needs-playwright)" = "$PLANNED_BROWSER"
test "$("${planner[@]}" --field cache-key)" = "$PLANNED_CACHE_KEY"
test "$("${planner[@]}" --field worktree-id)" = "$PLANNED_WORKTREE_ID"
test "$("${planner[@]}" --field artifact-stem)" = "$PLANNED_ARTIFACT_STEM"
mapfile -t fixture_paths < <("${planner[@]}" --field fixtures)
if (( ${#fixture_paths[@]} == 0 )); then
  echo "::error title=Empty App E2E shard::planner selected no fixtures"
  exit 1
fi
fixtures_csv="$(IFS=,; printf '%s' "${fixture_paths[*]}")"
node tools/support/compat/fixtures/fixture-fetch.ts fetch --recursive --jobs 4 --fixtures "$fixtures_csv"
