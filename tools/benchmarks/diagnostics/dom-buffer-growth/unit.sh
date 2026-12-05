#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/dom-buffer-growth"
target="$RUNNER_TEMP/dom-buffer-growth-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-candidate"
test -f "$target/.allocation-proof-owned"
mkdir -p results/unit
set +e
(
  cd "$GITHUB_WORKSPACE/candidate"
  CARGO_TARGET_DIR="$target" cargo test --locked --profile bench -p vize_l4 --lib \
    rendered_event_body_bounds_spare_heap_without_changing_code -- --nocapture
) 2>&1 | tee results/unit/regression.log
unit_status=${PIPESTATUS[0]}
set -e
printf '%s\n' "$unit_status" > results/unit/exit-status.txt
python3 "$driver/driver.py" unit "$unit_status"
binary="$(python3 "$driver/driver.py" unit_path)"
for filter in string_literal_tests newline_; do
  set +e
  "$binary" "$filter" --nocapture 2>&1 | tee "results/unit/$filter.log"
  oracle_status=${PIPESTATUS[0]}
  set -e
  printf '%s\n' "$oracle_status" > "results/unit/$filter-exit-status.txt"
  python3 "$driver/driver.py" oracle "$filter" "$oracle_status"
done
git -C "$GITHUB_WORKSPACE/candidate" diff --quiet HEAD --
exit "$unit_status"
