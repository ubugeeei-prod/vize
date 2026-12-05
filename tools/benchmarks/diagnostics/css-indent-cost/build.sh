#!/usr/bin/env bash
set -euo pipefail
mkdir -p results/build results/bin
driver="$GITHUB_WORKSPACE/driver/tools/benchmarks/diagnostics/css-indent-cost"
for role in base head; do
  source_root="$GITHUB_WORKSPACE/$role"
  expected="$BASE_SHA"
  if [ "$role" = head ]; then expected="$HEAD_SHA"; fi
  test "$(git -C "$source_root" rev-parse HEAD)" = "$expected"
  git -C "$source_root" diff --exit-code HEAD --
  test -z "$(git -C "$source_root" status --porcelain --untracked-files=all)"
  git -C "$source_root" show HEAD:Cargo.toml | sha256sum > "results/build/$role-manifest.sha256"
  for file in Cargo.lock rust-toolchain.toml .cargo/config.toml; do
    sha256sum "$source_root/$file" >> "results/build/$role-inputs.sha256"
  done
  cp "$driver/observer.rs" "$source_root/crates/vize_glyph/examples/css_indent_cost.rs"
  test "$(git -C "$source_root" status --porcelain --untracked-files=all)" = '?? crates/vize_glyph/examples/css_indent_cost.rs'
  git -C "$source_root" diff --exit-code HEAD --
  sha256sum "$source_root/crates/vize_glyph/examples/css_indent_cost.rs" > "results/build/$role-observer.sha256"
  # Cargo can reuse stale workspace artifacts from copied targets when fresh
  # source checkout mtimes predate the old build. Never copy a target graph.
  target="$RUNNER_TEMP/css-indent-cost-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$role"
  test ! -e "$target"
  mkdir "$target"
  printf '%s\n' "$target" > "results/build/$role-target.txt"
  (
    cd "$source_root"
    CARGO_TARGET_DIR="$target" cargo build --locked --profile ci-opt -p vize_glyph --example css_indent_cost
  ) 2>&1 | tee "results/build/$role.log"
  cp "$target/ci-opt/examples/css_indent_cost" "results/bin/$role"
  git -C "$source_root" diff --exit-code HEAD --
  git -C "$source_root" status --porcelain --untracked-files=all > "results/build/$role-status.txt"
done
test "$(sha256sum results/bin/base | cut -d' ' -f1)" != "$(sha256sum results/bin/head | cut -d' ' -f1)"
rustc --version --verbose > results/build/rustc.txt
cargo --version --verbose > results/build/cargo.txt
python3 --version > results/build/python.txt
uname -a > results/build/kernel.txt
lscpu > results/build/cpu.txt
python3 - <<'PY' > results/build/compiler-env.json
import json, os
keys = ['CARGO_BUILD_JOBS', 'CARGO_INCREMENTAL', 'RUSTUP_TOOLCHAIN', 'RUSTFLAGS',
        'CARGO_ENCODED_RUSTFLAGS', 'RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER',
        'VIZE_RUSTC_FRONTEND_JOBS']
print(json.dumps({key: os.environ.get(key) for key in keys}, indent=2))
PY
sha256sum "$driver/observer.rs" "$driver/paired.py" "$driver/build.sh" > results/build/driver.sha256
printf '%s\n' "$BASE_SHA" > results/build/base-sha.txt
printf '%s\n' "$HEAD_SHA" > results/build/head-sha.txt
printf '%s\n' "$DRIVER_SHA" > results/build/driver-sha.txt
for file in Cargo.lock Cargo.toml rust-toolchain.toml .cargo/config.toml; do
  test "$(sha256sum "base/$file" | cut -d' ' -f1)" = "$(sha256sum "head/$file" | cut -d' ' -f1)"
done
