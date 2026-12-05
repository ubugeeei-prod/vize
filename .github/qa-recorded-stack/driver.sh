#!/usr/bin/env bash
set -euo pipefail
source_sha=dd72238f11413e2a753d81783a6ba245fe46431a
test_name=l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack
probe_root="$RUNNER_TEMP/recorded-stack-probe"
evidence="$probe_root/evidence"
mkdir -p "$evidence"
test ! -e "$evidence/selected-child.invoked"
test ! -e "$evidence/child"
test "$DIAGNOSTIC_TARGET" = darwin-arm64
test "$DIAGNOSTIC_HOST_ONLY" = true
printf 'target=%s\nhost_only=%s\n' "$DIAGNOSTIC_TARGET" "$DIAGNOSTIC_HOST_ONLY" > "$evidence/dispatch-inputs.txt"
test "$(git rev-parse HEAD)" = "$source_sha"
test -z "$(git status --porcelain)"
test -z "${RUST_MIN_STACK+x}"
test -z "${INSTA_UPDATE+x}"
test -z "${UPDATE_SNAPSHOTS+x}"
command -v gdb > "$evidence/gdb-path.txt"
gdb --version > "$evidence/gdb-version.txt"
gdb -q -nx -batch -ex 'python import gdb,json; print("gdb-python-ready")' > "$evidence/gdb-python-preflight.txt"
grep -Fx 'gdb-python-ready' "$evidence/gdb-python-preflight.txt"
rustc -V | grep -F 'rustc 1.100.0 '
cargo llvm-cov --version | grep -Fx 'cargo-llvm-cov 0.8.7'
cargo nextest --version | grep -F '0.9.146'
python3 "$probe_root/receipt.py" "$evidence/before"
cp crates/vize_atelier_dom/tests/l4_recorded_links.rs "$evidence/original-test.rs"
printf '%s\n' 'Only observational Cargo target-runner/GDB transport differs. Source/profile/input/stack assertions are untreated. No debugger status is test qualification.' > "$evidence/boundary.txt"
mkdir -p "$probe_root/previous-generated"
for generated in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml target/llvm-cov/source-summary.json; do
  if test -f "$generated"; then mv "$generated" "$probe_root/previous-generated/$(basename "$generated").$(date +%s%N)"; fi
done
printf '%s\n' "cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E test(=$test_name)" > "$evidence/argv.txt"
set +e
STACK_FRAME_PROBE_ROOT="$probe_root" CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUNNER="$probe_root/gdb_runner.py" cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E "test(=$test_name)" 2>&1 | tee "$evidence/run.log"
run_rc=${PIPESTATUS[0]}
set -e
printf '%s\n' "$run_rc" > "$evidence/command-exit.txt"
python3 "$probe_root/collect_junit.py" "$evidence" "$test_name" "$run_rc" > "$evidence/junit-validation.log"
test "$(cat "$evidence/selected-child.invoked")" = 1
test ! -f "$evidence/unexpected-runner-invocation.json"
test -z "$(git status --porcelain)"
python3 "$probe_root/receipt.py" "$evidence/after"
# Retain the exact generated subject remotely in a separate artifact; never download it locally here.
if test -f "$probe_root/original-subject.bin"; then
  gzip -c "$probe_root/original-subject.bin" > "$probe_root/original-subject.bin.gz"
fi
python3 - "$evidence/child/exit-mapping.json" <<'PY'
from pathlib import Path
import json,sys
m=json.loads(Path(sys.argv[1]).read_text())
assert m['observationOnly'] and m['subjectBytesUnchanged']
print(json.dumps(m))
assert m['inferiorSignals'], 'no authoritative fatal frame captured'
PY
# A captured fatal frame remains a failing diagnostic job, not a repaired test.
exit 1
