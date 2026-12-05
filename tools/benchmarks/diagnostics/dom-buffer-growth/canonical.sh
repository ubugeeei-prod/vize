#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/dom-buffer-growth"
source_root="$GITHUB_WORKSPACE/candidate"
target="$RUNNER_TEMP/dom-buffer-growth-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-candidate"
test "$(git -C "$source_root" rev-parse HEAD)" = "$HEAD_SHA"
git -C "$source_root" diff --quiet HEAD --
test -z "$(git -C "$source_root" status --porcelain --untracked-files=all)"
test -f "$target/.allocation-proof-owned"
test "$(find "$target" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1
mkdir -p results/canonical
set +e
(
  cd "$source_root"
  export CARGO_TARGET_DIR="$target"
  bash -e -o pipefail .github/scripts/workflows/full-qualification/davinci-allocation-gate.sh
) 2>&1 | tee results/canonical/gate.log
canonical_status=${PIPESTATUS[0]}
set -e
printf '%s\n' "$canonical_status" > results/canonical/exit-status.txt
python3 "$driver/driver.py" canonical "$canonical_status"
git -C "$source_root" diff --quiet HEAD --
exit "$canonical_status"
