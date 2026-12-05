#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/allocation-proof"
source_root="$GITHUB_WORKSPACE/fix"
target="$RUNNER_TEMP/allocation-proof-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-fix"
test "$(git -C "$source_root" rev-parse HEAD)" = "$FIX_SHA"
git -C "$source_root" diff --quiet HEAD --
test -z "$(git -C "$source_root" status --porcelain --untracked-files=all)"
test -f "$target/.allocation-proof-owned"
test "$(find "$target" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1
mkdir -p results/canonical
set +e
(
  cd "$source_root"
  export CARGO_TARGET_DIR="$target"
  # The canonical script and all commands/flags/windows/budgets are unchanged.
  bash -e -o pipefail .github/scripts/workflows/full-qualification/davinci-allocation-gate.sh
) 2>&1 | tee results/canonical/gate.log
canonical_status=${PIPESTATUS[0]}
set -e
printf '%s\n' "$canonical_status" > results/canonical/exit-status.txt
python3 "$driver/driver.py" canonical "$canonical_status"
git -C "$source_root" diff --quiet HEAD --
# Do not accept expected breaches, refresh budgets, or hide the skipped && tail.
exit "$canonical_status"
