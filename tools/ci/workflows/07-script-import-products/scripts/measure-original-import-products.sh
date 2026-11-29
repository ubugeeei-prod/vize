#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/07-script-import-products/scripts/measure-original-import-products.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
report="$RUNNER_TEMP/original-import-products"
mkdir -p "$report"
git rev-parse HEAD > "$report/revision.txt"
printf 'workflow_sha=%s\nworkflow_ref=%s\nevent_sha=%s\n' "$GITHUB_WORKFLOW_SHA" "$GITHUB_WORKFLOW_REF" "$GITHUB_SHA" > "$report/workflow.txt"
rustc --version --verbose > "$report/rustc.txt"
uname -a > "$report/host.txt"
printf 'runner=%s\nos=%s\narch=%s\nbuild_jobs=%s\n' "$RUNNER_NAME" "$RUNNER_OS" "$RUNNER_ARCH" "$CARGO_BUILD_JOBS" > "$report/runner.txt"
getconf _NPROCESSORS_ONLN > "$report/online-cpus.txt"
export VIZE_ORIGINAL_IMPORT_INPUTS="$report/tracked-vue-inputs"
git ls-files -z -- '*.vue' > "$VIZE_ORIGINAL_IMPORT_INPUTS"
cargo test --locked --profile ci-opt -p vize_l2 --features script-declaration-queries --lib query::script:: -- --nocapture --test-threads=1 2>&1 | tee "$report/shared-query.log"
flags=(--locked --profile ci-opt -p vize_canon --features original-import-products --lib)
printf '%s\n' "${flags[*]}" > "$report/cargo-flags.txt"
cargo clippy "${flags[@]}" --no-deps -- -D warnings 2>&1 | tee "$report/clippy.log"
cargo test "${flags[@]}" generator::imports::original::tests:: -- --nocapture --test-threads=1 2>&1 | tee "$report/controlled-parity.log"
cargo test "${flags[@]}" original_import_documents_on_tracked_sources -- --ignored --nocapture --test-threads=1 2>&1 | tee "$report/original-sources.log"
cargo test "${flags[@]}" original_import_document_resources -- --ignored --nocapture --test-threads=1 2>&1 | tee "$report/paired-resources.log"
