#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-performance-observation/build-normal-source-binaries-in-independent-fresh-targets.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
# CARGO_BUILD_JOBS=8 keeps each build to half the 16-vCPU runner, so the two
# fresh targets build at the same time instead of one after the other.
pids=()
for role in base head; do
  target="$RUNNER_TEMP/pr-performance-$role-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  node driver/.x/benchmarks/scripts/pr-performance-build.ts \
    --source-root "$GITHUB_WORKSPACE/$role" --target-dir "$target" \
    --binary "$target/ci-opt/vize" --role "$role" \
    --receipt "$GITHUB_WORKSPACE/performance-observation/build/$role.json" \
    > "$RUNNER_TEMP/pr-performance-build-$role.log" 2>&1 &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
for role in base head; do
  echo "::group::$role build"
  cat "$RUNNER_TEMP/pr-performance-build-$role.log"
  echo "::endgroup::"
done
[[ "$status" == 0 ]]
