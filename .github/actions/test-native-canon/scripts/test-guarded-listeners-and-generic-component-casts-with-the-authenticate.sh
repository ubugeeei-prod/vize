#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-guarded-listeners-and-generic-component-casts-with-the-authenticate.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
test -x "$VIZE_TEST_CONTENT_MAPPER_TSGO"
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::callback_ref_lazy_globals_14779::recursive_globals_remain_lazy_for_separate_and_shared_vue_installs --exact --nocapture --color never | tee "$RUNNER_TEMP/callback-ref-recursive-globals-14779.log"
grep -Eq '^test result: ok\. 1 passed; 0 failed;' "$RUNNER_TEMP/callback-ref-recursive-globals-14779.log"
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::nested_function_guard_11853::standard_tsgo_nested_function_guards_keep_listener_reads_and_real_errors --ignored --exact --nocapture
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::generic_component_cast_11966::standard_tsgo_accepts_generic_slots_and_emits_component_cast --ignored --exact --nocapture
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::vfor_const_listener_narrowing_11973::standard_tsgo_keeps_v_for_const_narrowing_in_listener_callbacks content_mapper_tsgo_cli::replayed_pattern_duplicates::standard_tsgo_reports_each_replayed_pattern_diagnostic_once --ignored --exact --nocapture
npm install --prefix "$RUNNER_TEMP/tanstack-slot-14824" --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org @tanstack/table-core@8.21.3
export VIZE_TEST_TANSTACK_TABLE_CORE="$RUNNER_TEMP/tanstack-slot-14824/node_modules/@tanstack/table-core"
cat "$RUNNER_TEMP/tanstack-slot-14824/package-lock.json"
cargo test --locked --profile ci -p vize --test integration -- content_mapper_tsgo_cli::runtime_null_use_14812:: content_mapper_tsgo_cli::imported_ref_slots_14815:: content_mapper_tsgo_cli::tanstack_cell_context_slots_14824:: content_mapper_tsgo_cli::relative_sibling_slots_14835:: --nocapture --color never | tee "$RUNNER_TEMP/incoming-runtime-props-slots.log"
grep -Fq 'runtime-null-use-14812-actual-packets 20' "$RUNNER_TEMP/incoming-runtime-props-slots.log"
grep -Fq 'imported-ref-slots-14815-actual-packets 22' "$RUNNER_TEMP/incoming-runtime-props-slots.log"
grep -Fq 'tanstack-cell-context-slots-14824-actual-packets 24' "$RUNNER_TEMP/incoming-runtime-props-slots.log"
grep -Fq 'relative-sibling-slots-14835-actual-packets 20' "$RUNNER_TEMP/incoming-runtime-props-slots.log"
grep -Eq '^test result: ok\. 4 passed; 0 failed;' "$RUNNER_TEMP/incoming-runtime-props-slots.log"
