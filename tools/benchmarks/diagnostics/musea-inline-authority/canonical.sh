#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/musea-inline-authority"
source_root="$GITHUB_WORKSPACE/candidate"
target="$RUNNER_TEMP/musea-authority-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-candidate"
test "$(git -C "$source_root" rev-parse HEAD)" = "$HEAD_SHA"
git -C "$source_root" diff --quiet HEAD --
test -f "$target/.musea-proof-owned"
test "$(find "$target" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1
mkdir -p results/canonical
set +e
(
  cd "$source_root"
  export CARGO_TARGET_DIR="$target"
  cargo bench -p vize_musea --bench davinci_art -- --quick && \
    rust-script tools/commands/davinci/bench-compare.rs \
      --bench s1_to_s2_lower_vfor_three_aliases \
      --bench s1_to_s2_emit_von_two_per_bucket \
      --bench s1_to_s2_emit_p2_11_dom_surface \
      --bench s1_to_s2_emit_helper_rich_large \
      --bench s1_to_s2_pass_template_complexity \
      --bench patina_jsx_markup_one_root \
      --bench patina_s2_markup_one_root \
      --bench musea_parse_art_define_art \
      --bench musea_parse_art_legacy_attrs \
      --bench musea_parse_art_inline
) 2>&1 | tee results/canonical/gate.log
canonical_status=${PIPESTATUS[0]}
set -e
printf '%s\n' "$canonical_status" > results/canonical/exit-status.txt
python3 "$driver/driver.py" canonical "$canonical_status"
git -C "$source_root" diff --quiet HEAD --
exit "$canonical_status"
