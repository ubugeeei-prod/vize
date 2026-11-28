#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/07-native-script-checker-products/scripts/measure-native-script-checker-products.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
report="$RUNNER_TEMP/native-script-checker-products"
mkdir -p "$report"
git rev-parse HEAD > "$report/revision.txt"
printf 'workflow_sha=%s\nworkflow_ref=%s\nevent_commit=%s\n' "$GITHUB_WORKFLOW_SHA" "$GITHUB_WORKFLOW_REF" "$GITHUB_SHA" > "$report/workflow.txt"
rustc --version --verbose > "$report/rustc.txt"
uname -a > "$report/host.txt"
printf 'runner=%s\nos=%s\narch=%s\nbuild_jobs=%s\n' "$RUNNER_NAME" "$RUNNER_OS" "$RUNNER_ARCH" "$CARGO_BUILD_JOBS" > "$report/runner.txt"
getconf _NPROCESSORS_ONLN > "$report/online-cpus.txt"
export VIZE_SCRIPT_QUERY_INPUTS="$report/tracked-vue-inputs"
git ls-files -z -- '*.vue' > "$VIZE_SCRIPT_QUERY_INPUTS"
export VIZE_SETUP_ACTION_INPUTS="$VIZE_SCRIPT_QUERY_INPUTS"
flags=(--locked --profile ci-opt -p vize_maestro --features experimental-checker-script-queries,experimental-setup-actions,micro-profiling --lib)
printf '%s\n' "${flags[*]}" > "$report/cargo-flags.txt"
phase_failures=0
run_phase() {
  local phase_log="$1"
  local phase_exit=0
  shift
  if "$@" 2>&1 | tee "$report/$phase_log"; then
    printf '%s\t0\n' "$phase_log" >> "$report/phase-status.tsv"
  else
    phase_exit=$?
    printf '%s\t%s\n' "$phase_log" "$phase_exit" >> "$report/phase-status.tsv"
    phase_failures=1
  fi
}
# Collect every independent result. Any failed original or added gate keeps
# the entire qualification failed; later evidence cannot mask an early failure.
run_phase setup-clippy.log cargo clippy "${flags[@]}" --no-deps -- -D warnings
run_phase controlled-parity.log cargo test "${flags[@]}" source_project::script_queries:: -- --nocapture --test-threads=1
run_phase original-sources.log cargo test "${flags[@]}" original_native_editor_and_checker_packets -- --ignored --nocapture --test-threads=1
run_phase paired-resources.log cargo test "${flags[@]}" native_editor_checker_resources -- --ignored --nocapture --test-threads=1
run_phase setup-controlled-parity.log cargo test "${flags[@]}" ide::code_action:: -- --nocapture --test-threads=1
run_phase setup-original-sources.log cargo test "${flags[@]}" original_setup_action_packets -- --ignored --nocapture --test-threads=1
run_phase setup-paired-resources.log cargo test "${flags[@]}" original_setup_action_resources -- --ignored --nocapture --test-threads=1
run_phase setup-native-paired-resources.log cargo test "${flags[@]}" native_setup_action_resources -- --ignored --nocapture --test-threads=1
run_phase native-editor-paired-resources.log cargo test "${flags[@]}" original_lowering_and_script_products_across_edits -- --ignored --nocapture --test-threads=1
exit "$phase_failures"
