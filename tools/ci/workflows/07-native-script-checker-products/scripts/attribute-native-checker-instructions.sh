#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/07-native-script-checker-products/scripts/attribute-native-checker-instructions.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
report="$RUNNER_TEMP/native-script-checker-products/instruction-attribution"
mkdir -p "$report"
git rev-parse HEAD > "$report/revision.txt"
git cat-file -e 85a485547298f16f6c352ec35c98e237e3d60c71^{commit} 2>/dev/null || git fetch --no-tags --depth=1 origin 85a485547298f16f6c352ec35c98e237e3d60c71 > "$report/anchor-fetch.log" 2>&1
sudo apt-get update > "$report/tool-install.log" 2>&1
sudo apt-get install -y valgrind jq >> "$report/tool-install.log" 2>&1
valgrind --version > "$report/valgrind.txt"
node --version > "$report/node.txt"
rustc --version --verbose > "$report/rustc.txt"
getconf GNU_LIBC_VERSION > "$report/libc.txt"
uname -a > "$report/host.txt"
export SOURCE_DATE_EPOCH=1795532544
test -z "${CARGO_ENCODED_RUSTFLAGS-}"
export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C target-cpu=x86-64"
printf '%s\n' "$RUSTFLAGS" > "$report/rustflags.txt"
flags=(--locked --profile ci-opt -p vize_maestro --features experimental-checker-script-queries,micro-profiling,davinci_harness/instruction-counts --lib --config 'profile.ci-opt.strip="none"')
printf '%s\n' "${flags[*]}" > "$report/cargo-flags.txt"
node --test tools/benchmarks/scripts/native-checker-instruction-attribution.test.mjs > "$report/observer-controls.log" 2>&1
cargo test "${flags[@]}" source_project::script_queries:: -- --nocapture --test-threads=1 > "$report/controlled-parity.log" 2>&1
cargo test "${flags[@]}" --no-run --message-format=json > "$report/cargo-artifacts.jsonl" 2> "$report/cargo-build.stderr.txt"
jq -r -f "$VIZE_CI_FILES/native-checker-instruction-binary.jq" "$report/cargo-artifacts.jsonl" > "$report/binary.paths"
mapfile -t binaries < "$report/binary.paths"
test "${#binaries[@]}" -eq 1
test -x "${binaries[0]}"
cp "${binaries[0]}" "$report/query-probe"
sha256sum "$report/query-probe" > "$report/query-probe.sha256"
nm -C "$report/query-probe" > "$report/query-probe.symbols.txt"
test -s "$report/query-probe.symbols.txt"
node tools/benchmarks/scripts/native-checker-instruction-attribution.mjs --binary "$report/query-probe" --out "$report" > "$report/observer.stdout.txt" 2> "$report/observer.stderr.txt"
