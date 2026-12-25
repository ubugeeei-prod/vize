#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-mixed-script-destructured-static-refs-and-authored-ownership.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -uo pipefail
unset VIZE_TEST_DISABLE_TSGO
mixed_ref_status=0
cargo test --locked --profile ci -p vize_semantic --lib script_parser::tests::destructure_spans::destructured_bindings_keep_authored_identifier_spans -- --exact --nocapture || mixed_ref_status=1
cargo test --locked --profile ci -p vize_typechecker --features legacy --lib virtual_ts::tests::unused_refs::mixed_scripts:: -- --nocapture || mixed_ref_status=1
cargo test --locked --profile ci -p vize_typechecker --features legacy --lib virtual_ts::scope::event_handler::contextual_listener::tests::contextual_listener_complete_projection_and_mapping_packets -- --exact --nocapture || mixed_ref_status=1
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::dynamic_template_refs::mixed_scripts::native_cli_mixed_script_static_refs_keep_destructured_reads_and_true_unused --ignored --exact --nocapture || mixed_ref_status=1
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::dynamic_template_refs::mixed_scripts::protocol::standard_tsgo_mixed_script_static_refs_keep_runtime_reads_and_authored_errors --ignored --exact --nocapture || mixed_ref_status=1
exit "$mixed_ref_status"
