#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/dom-buffer-growth"
mkdir -p results/build results/observations
for role in base head; do
  source_root="$GITHUB_WORKSPACE/$role"
  target="$RUNNER_TEMP/dom-buffer-growth-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$role"
  test -f "$target/.allocation-proof-owned"
  test "$(find "$target" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1
  (
    cd "$source_root"
    CARGO_TARGET_DIR="$target" cargo build --locked --profile bench \
      -p vize_l1_to_l2 --example dom_buffer_growth_observer \
      --message-format=json-render-diagnostics
  ) 2>&1 | tee "results/build/$role.jsonl"
  binary="$(python3 "$driver/driver.py" executable "$role")"
  sha256sum "$binary" > "results/build/$role-binary.sha256"
  "$binary" \
    "$GITHUB_WORKSPACE/results/inputs/$role/s1_to_s2_emit_von_two_per_bucket.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/s1_to_s2_emit_p2_11_dom_surface.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/s1_to_s2_emit_helper_rich_large.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/escaped_component.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/escaped_directive.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/unicode_cdata.vue" \
    "$GITHUB_WORKSPACE/results/inputs/$role/unicode_astral.vue" \
    > "results/observations/$role.jsonl" 2> "results/observations/$role.stderr"
  python3 "$driver/driver.py" observation "$role"
  git -C "$source_root" diff --quiet HEAD --
  sha256sum --check "results/build/$role-binary.sha256"
  test "$target" = "$RUNNER_TEMP/dom-buffer-growth-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$role"
  test -f "$target/.allocation-proof-owned"
  rm -rf -- "$target"
done
python3 "$driver/driver.py" compare
