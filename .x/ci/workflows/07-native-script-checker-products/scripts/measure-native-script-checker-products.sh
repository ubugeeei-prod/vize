#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-native-script-checker-products/scripts/measure-native-script-checker-products.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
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
flags=(--locked --profile ci-opt -p vize_language_server --features experimental-checker-script-queries,micro-profiling --lib)
printf '%s\n' "${flags[*]}" > "$report/cargo-flags.txt"
cargo test "${flags[@]}" source_project::script_queries:: -- --nocapture --test-threads=1 2>&1 | tee "$report/controlled-parity.log"
cargo test "${flags[@]}" original_native_editor_and_checker_packets -- --ignored --nocapture --test-threads=1 2>&1 | tee "$report/original-sources.log"
cargo test "${flags[@]}" native_editor_checker_resources -- --ignored --nocapture --test-threads=1 2>&1 | tee "$report/paired-resources.log"
cargo test "${flags[@]}" original_lowering_and_script_products_across_edits -- --ignored --nocapture --test-threads=1 2>&1 | tee "$report/native-editor-paired-resources.log"
