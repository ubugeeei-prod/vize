#!/usr/bin/env bash
set -euo pipefail
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/musea-inline-authority"
mkdir -p results/build results/observations
for role in base head; do
  source_root="$GITHUB_WORKSPACE/$role"
  target="$RUNNER_TEMP/musea-authority-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$role"
  test -f "$target/.musea-proof-owned"
  test "$(find "$target" -mindepth 1 -maxdepth 1 | wc -l)" -eq 1
  (
    cd "$source_root"
    CARGO_TARGET_DIR="$target" cargo build --locked --profile bench \
      -p vize_musea --example musea_authority_observer \
      --message-format=json-render-diagnostics
  ) 2>&1 | tee "results/build/$role.jsonl"
  binary="$(python3 "$driver/driver.py" executable "$role")"
  sha256sum "$binary" > "results/build/$role-binary.sha256"
  "$binary" "$driver/authority.vue" "$GITHUB_WORKSPACE/results/observations/$role" \
    > "results/observations/$role.stdout" 2> "results/observations/$role.stderr"
  git -C "$source_root" diff --quiet HEAD --
  test "$(git -C "$source_root" status --porcelain --untracked-files=all)" = \
    "?? crates/vize_musea/examples/musea_authority_observer.rs"
  sha256sum --check "results/build/$role-binary.sha256"
  test "$target" = "$RUNNER_TEMP/musea-authority-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$role"
  test -f "$target/.musea-proof-owned"
  rm -rf -- "$target"
done
python3 "$driver/driver.py" compare
