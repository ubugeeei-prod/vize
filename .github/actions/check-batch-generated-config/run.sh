#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/check-batch-generated-config/run.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
cargo test --locked --profile ci-opt -p vize_typechecker --lib nested_generated_config:: -- --nocapture
cargo test --locked --profile ci-opt -p vize_typechecker --test tier_l_incremental failure::tests:: -- --nocapture
export VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR="${VIZE_NESTED_BATCH_CAPTURE_DIR:-target/vize-tests/metrics}/snapshot-source"
mkdir -p "$VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR"
cargo test --locked --profile ci-opt -p vize_typechecker_client --doc SnapshotSourceText -- --nocapture | tee "$VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR/doctests.log"
rg -F 'test result: ok. 3 passed; 0 failed;' "$VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR/doctests.log"
cargo test --locked --profile ci-opt -p vize_typechecker_client --lib lsp_client::editor_lsp::snapshot_source:: -- --nocapture
cargo test --locked --profile ci-opt -p vize_typechecker_client --lib lsp_client::editor_lsp::snapshot_source::tests::native::actual_native_ -- --ignored --nocapture
cargo test --locked -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_lowering_corpus -- --nocapture
cargo test --locked -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_dom_corpus -- --nocapture
cargo test --locked -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_remarks_corpus -- --nocapture
cargo test --locked -p vize_typechecker --features legacy-differential --test davinci_projection_differential -- --nocapture
