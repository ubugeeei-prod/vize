#!/usr/bin/env bash
set -euo pipefail
source_sha=dd72238f11413e2a753d81783a6ba245fe46431a
test_name=l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack
test_file=crates/vize_atelier_dom/tests/l4_recorded_links.rs
probe_root="$RUNNER_TEMP/recorded-stack-probe"
evidence="$probe_root/evidence"
mkdir -p "$evidence"
test "$DIAGNOSTIC_TARGET" = darwin-arm64
test "$DIAGNOSTIC_HOST_ONLY" = true
printf 'target=%s\nhost_only=%s\n' "$DIAGNOSTIC_TARGET" "$DIAGNOSTIC_HOST_ONLY" > "$evidence/dispatch-inputs.txt"
test "$(git rev-parse HEAD)" = "$source_sha"
test -z "$(git status --porcelain)"
test -z "${INSTA_UPDATE+x}"
test -z "${UPDATE_SNAPSHOTS+x}"
rustc -V | grep -F 'rustc 1.100.0 '
cargo llvm-cov --version | grep -Fx 'cargo-llvm-cov 0.8.7'
cargo nextest --version | grep -F '0.9.146'
python3 "$probe_root/receipt.py" "$evidence/untreated"
cp "$test_file" "$evidence/untreated/test.rs"
cargo llvm-cov show-env --sh > "$evidence/untreated/llvm-cov-env.sh"
# Build/list metadata under the tool's identical LLVM environment; no test body runs.
(
  eval "$(cat "$evidence/untreated/llvm-cov-env.sh")"
  cargo nextest list --workspace --profile full --target-dir target/llvm-cov-target --message-format json -E "test(=$test_name)" > "$probe_root/untreated-nextest-list.json" 2> "$evidence/untreated/list.stderr.log"
)
python3 - "$probe_root/untreated-nextest-list.json" "$evidence/untreated" "$test_name" <<'PY_BINARY_METADATA'
import json,sys,gzip,hashlib
from pathlib import Path
p,out,name=Path(sys.argv[1]),Path(sys.argv[2]),sys.argv[3]
raw=p.read_bytes();doc=json.loads(raw)
suite=doc['rust-suites']['vize_atelier_dom::integration']
assert suite['package-name']=='vize_atelier_dom' and suite['binary-name']=='integration'
case=suite['testcases'][name];assert case['filter-match']['status']=='matches' and not case['ignored']
(out/'selected-binary-metadata.json').write_text(json.dumps({'suite':suite,'fullListSha256':hashlib.sha256(raw).hexdigest()},indent=2)+'\n')
with gzip.open(out/'nextest-list.json.gz','wb') as f:f.write(raw)
PY_BINARY_METADATA
test -z "$(git status --porcelain)"
printf '%s\n' "cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E test(=$test_name)" > "$evidence/untreated/argv.txt"
mkdir -p "$probe_root/previous-generated"
for generated in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml target/llvm-cov/source-summary.json; do
  if test -f "$generated"; then mv "$generated" "$probe_root/previous-generated/$(basename "$generated").$(date +%s%N)"; fi
done
set +e
cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E "test(=$test_name)" 2>&1 | tee "$evidence/untreated/run.log"
untreated_rc=${PIPESTATUS[0]}
set -e
printf '%s\n' "$untreated_rc" > "$evidence/untreated/exit-status.txt"
python3 "$probe_root/collect_junit.py" "$evidence/untreated" "$test_name" "$untreated_rc"
if test -f target/llvm-cov/source-summary.json; then cp target/llvm-cov/source-summary.json "$evidence/untreated/coverage-summary.json"; fi
test -z "$(git status --porcelain)"
# The current Cargo/nextest metadata selects the executable; never pick cached first/mtime.
python3 - "$evidence/untreated/selected-binary-metadata.json" "$probe_root/original-test-binary" "$evidence/untreated/binary.json" <<'PY_SAVE_ORIGINAL'
from pathlib import Path
import subprocess,sys,hashlib,json,shutil,os
metadata=json.loads(Path(sys.argv[1]).read_text());destination,receipt=sys.argv[2:]
p=Path(metadata['suite']['binary-path']).resolve();assert p.is_file()
name='l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack'
listed=subprocess.run([str(p),'--list','--format','terse'],capture_output=True,text=True,env={**os.environ,'LLVM_PROFILE_FILE':str(Path(destination).parent/'list-%p.profraw')})
assert listed.returncode==0 and name+': test' in listed.stdout.splitlines()
shutil.copy2(p,destination)
Path(receipt).write_text(json.dumps({'originalPath':str(p),'savedOriginalPath':destination,'sha256':hashlib.sha256(Path(destination).read_bytes()).hexdigest(),'selectedTest':name,'listOnlyArgv':[str(p),'--list','--format','terse']},indent=2)+'\n')
PY_SAVE_ORIGINAL
python3 "$probe_root/phase_overlay.py" "$test_file"
changed=$(git diff --name-only HEAD)
test "$changed" = "$test_file"
git diff --exit-code HEAD -- crates/vize_atelier_dom/src crates/vize_atelier_core/src davinci > "$evidence/production-diff.txt"
python3 "$probe_root/receipt.py" "$evidence/phased"
cp "$test_file" "$evidence/phased/test.rs"
cargo llvm-cov show-env --sh > "$evidence/phased/llvm-cov-env.sh"
git diff -- "$test_file" > "$evidence/phased/test-only-overlay.diff"
printf '%s\n' 'Only phase markers, a final Drop marker and a unique child name differ. Instrumentation can perturb stack/codegen; phase green is not a repair or qualification.' > "$evidence/phased/perturbation-boundary.txt"
printf '%s\n' "cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E test(=$test_name) --success-output final" > "$evidence/phased/argv.txt"
mkdir -p "$probe_root/previous-generated"
for generated in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml target/llvm-cov/source-summary.json; do
  if test -f "$generated"; then mv "$generated" "$probe_root/previous-generated/$(basename "$generated").$(date +%s%N)"; fi
done
set +e
cargo llvm-cov nextest --workspace --profile full --test-threads 8 --json --summary-only --output-path target/llvm-cov/source-summary.json -E "test(=$test_name)" --success-output final 2>&1 | tee "$evidence/phased/run.log"
phased_rc=${PIPESTATUS[0]}
set -e
printf '%s\n' "$phased_rc" > "$evidence/phased/exit-status.txt"
set +e
python3 "$probe_root/collect_junit.py" "$evidence/phased" "$test_name" "$phased_rc" > "$evidence/phased/junit-validation.log" 2>&1
phase_junit_guard_rc=$?
set -e
printf '%s\n' "$phase_junit_guard_rc" > "$evidence/phased/junit-validation-exit.txt"
if test -f target/llvm-cov/source-summary.json; then cp target/llvm-cov/source-summary.json "$evidence/phased/coverage-summary.json"; fi
# The marker world may overwrite the same executable path; record its own hash.
set +e
python3 - "$evidence/untreated/binary.json" "$evidence/phased/binary.json" <<'PY'
from pathlib import Path
import json,sys,hashlib
old=json.loads(Path(sys.argv[1]).read_text());p=Path(old['originalPath'])
digest=hashlib.sha256(p.read_bytes()).hexdigest()
Path(sys.argv[2]).write_text(json.dumps({'path':str(p),'sha256':digest,'world':'test-only phase overlay','differsFromUntreated':digest!=old['sha256']},indent=2)+'\n')
assert digest!=old['sha256'],'phase world did not produce a distinct executable'
PY
phase_binary_guard_rc=$?
set -e
printf '%s\n' "$phase_binary_guard_rc" > "$evidence/phased/binary-validation-exit.txt"
# Restore the original source before reading original DWARF lines in GDB.
cp "$evidence/untreated/test.rs" "$test_file"
test -z "$(git status --porcelain)"
untreated_failed=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["testOutcome"])' "$evidence/untreated/selected-outcome.json")
if test "$untreated_failed" = failed && command -v gdb >/dev/null 2>&1; then
  mkdir -p "$evidence/gdb-original"
  printf '%s\n' 'Original saved executable, original source restored; same inherited stack env. Debugger/argv is an additional observation, not nextest qualification.' > "$evidence/gdb-original/boundary.txt"
  printf '%s\n' "gdb -q -batch -ex 'set pagination off' -ex 'set confirm off' -ex 'set disable-randomization off' -ex run -ex 'thread apply all bt 80' --args $probe_root/original-test-binary --exact $test_name --nocapture" > "$evidence/gdb-original/argv.txt"
  python3 "$probe_root/receipt.py" "$evidence/gdb-original"
  gdb --version > "$evidence/gdb-original/gdb-version.txt"
  set +e
  LLVM_PROFILE_FILE="$probe_root/gdb-%p.profraw" gdb -q -batch -ex 'set pagination off' -ex 'set confirm off' -ex 'set disable-randomization off' -ex run -ex 'thread apply all bt 80' --args "$probe_root/original-test-binary" --exact "$test_name" --nocapture > "$evidence/gdb-original/trace.log" 2>&1
  gdb_rc=$?
  set -e
  printf '%s\n' "$gdb_rc" > "$evidence/gdb-original/exit-status.txt"
else
  printf 'untreated_exit=%s; gdb=%s\n' "$untreated_rc" "$(command -v gdb || printf unavailable)" > "$evidence/gdb-not-run.txt"
fi
printf 'untreated_exit=%s\nphased_exit=%s\n' "$untreated_rc" "$phased_rc" > "$evidence/outcomes.txt"
test -z "$(git status --porcelain)"
# An observed failure remains a failed diagnostic job, even after artifact capture.
if test "$untreated_rc" -ne 0 || test "$phased_rc" -ne 0 || test "$phase_junit_guard_rc" -ne 0 || test "$phase_binary_guard_rc" -ne 0; then exit 1; fi
