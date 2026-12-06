#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/qualify-directory-names.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
evidence="$RUNNER_TEMP/directory-name-qualification"
mkdir -p "$evidence"
test "$(git rev-parse HEAD)" = c40a42f1bc9cbaabb2fb2a7d125ff2c54ab0ef31
rustc -Vv > "$evidence/rustc.txt"
uname -a > "$evidence/kernel.txt"
dpkg-query -W 'libc6' > "$evidence/libc.txt"
git show --stat --oneline HEAD > "$evidence/source.txt"
cp crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index/linux_names.rs "$evidence/linux_names.rs"
cp crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index/linux_names/tests.rs "$evidence/tests.rs"
CARGO_TARGET_DIR="$GITHUB_WORKSPACE/target/name-normal" cargo test --locked --profile ci -p vize_atelier_sfc --lib script::context -- --test-threads=1 > "$evidence/normal.stdout" 2> "$evidence/normal.stderr"
RUSTC_BOOTSTRAP=1 RUSTFLAGS='-Zsanitizer=address -Cforce-frame-pointers=yes' ASAN_OPTIONS='detect_leaks=1:halt_on_error=1:abort_on_error=1' CARGO_TARGET_DIR="$GITHUB_WORKSPACE/target/name-address" cargo test --locked --profile ci --target x86_64-unknown-linux-gnu -p vize_atelier_sfc --lib script::context -- --test-threads=1 > "$evidence/address.stdout" 2> "$evidence/address.stderr"
