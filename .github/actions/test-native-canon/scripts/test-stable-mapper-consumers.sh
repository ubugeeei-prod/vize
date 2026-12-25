#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-stable-mapper-consumers.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
capture="$RUNNER_TEMP/native-snapshot-source/stable-mapper"
mkdir -p "$capture"
for checker in "$VIZE_TEST_CONTENT_MAPPER_TSGO" "$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc"; do
  runtime="$(realpath "$checker")"
  version="$("$runtime" --version)"
  log="$capture/snapshots-$version.log"
  VIZE_PLAIN_TYPE_PACKETS_CORSA_PATH="$runtime" VIZE_PLAIN_TYPE_PACKETS_REQUIRED=1 \
  VIZE_TEST_TSGO_PATH="$runtime" VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$runtime" \
    cargo test --locked --profile ci -p vize_linter --lib -- \
    linter::native_type_aware::plain_module_tests::packets::conditional_plain_type_packets_are_complete \
    linter::corsa_session::session::tests:: \
    --nocapture --color never 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 19 passed; 0 failed; 0 ignored;' "$log"
  VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$runtime" \
    cargo test --locked --profile ci -p vize --test integration -- \
    lint_rpc_profile_cli::real_lint_rpc_phases_preserve_complete_diagnostics \
    --exact --nocapture --color never 2>&1 | tee "$capture/profile-$version.log"
  grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$capture/profile-$version.log"
done
test -x "$VIZE_TEST_CONTENT_MAPPER_TSGO"
(
  export CORSA_PATH="$VIZE_TEST_CONTENT_MAPPER_TSGO"
  export VIZE_TEST_TSGO_PATH="$CORSA_PATH"
  export VIZE_TEST_REQUIRE_TSGO=1
  cargo test --locked --profile ci -p vize_typechecker --lib -- \
    batch::type_checker::tests::recent_issues::css_side_effect_import:: \
    --nocapture --color never 2>&1 | tee "$capture/css-exits.log"
  grep -Fq 'test result: ok. 3 passed; 0 failed; 0 ignored;' "$capture/css-exits.log"
  cargo test --locked --profile ci -p vize_typechecker --test native_syntax_semantics -- \
    unavailable_native_semantic_transport_cannot_report_empty_clean \
    --exact --nocapture --color never 2>&1 | tee "$capture/transport.log"
  grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$capture/transport.log"
  # The declaration consumer links the playground's locked Vue package.
  node .x/support/github/vp-install.ts --filter './playground'
  cargo test --locked --profile ci -p vize --test integration -- \
    check_cli::spread_instantiation_depth:: \
    check_packed_declaration_consumer_cli:: \
    check_plain_script_named_exports_cli::inline_declarations::inline_exports_emit_usable_declarations_for_a_separate_consumer \
    check_unknown_template_options_cli::original_unknown_template_options_have_complete_true_false_and_absent_vectors \
    check_vue_helper_scope_cli::original_outside_alias_sfc_keeps_models_callable_and_native_attributes_checked \
    --nocapture --color never --test-threads=1 2>&1 | tee "$capture/cli-exits.log"
  grep -Fq 'test result: ok. 9 passed; 0 failed; 0 ignored;' "$capture/cli-exits.log"
  cargo test --locked --profile ci -p vize_language_server --lib -- \
    ide::diagnostics::editor_typecheck_unknown_options_tests::original_unknown_options_preserve_complete_editor_vectors \
    --exact --nocapture --color never 2>&1 | tee "$capture/editor-exits.log"
  grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$capture/editor-exits.log"
)
editor_runtime="$(realpath "$VIZE_TEST_CONTENT_MAPPER_TSGO")"
test "$("$editor_runtime" --version)" = "Version 7.1.2"
VIZE_TEST_TSGO_PATH="$editor_runtime" CORSA_PATH="$editor_runtime" VIZE_TEST_REQUIRE_TSGO=1 \
  cargo test --locked --profile ci -p vize_language_server --lib -- \
    ide::diagnostics::editor_unparsed_script_tests:: \
    ide::diagnostics::editor_unparsed_art_script_tests:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$capture/unparsed-editor.log"
grep -Fq 'test result: ok. 9 passed; 0 failed; 0 ignored;' "$capture/unparsed-editor.log"
test -f "$VIZE_TEST_TANSTACK_TABLE_CORE/package.json"
node .x/support/github/check-recorded-sha256.ts tests/_fixtures/differential/typechecker/snapshot-source-text/protocol10-712.sha256
test "$("$VIZE_TEST_CONTENT_MAPPER_TSGO" --version)" = "Version 7.1.2"
# Both macro oracles resolve the locked Vue 3.5 package from cli/npm/vize.
node .x/support/github/vp-install.ts --filter './cli/npm/vize'
for checker in "$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc" "$VIZE_TEST_CONTENT_MAPPER_TSGO"; do
  version="$("$checker" --version)"
  log="$capture/configured-projects-$version.log"
  VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$checker" \
    cargo test --locked --profile ci -p vize --test integration -- \
    check_tsconfig_bom_cli:: check_tsconfig_types_extends_cli:: \
    check_tsconfig_ignore_cli:: check_outside_import_types_cli:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 16 passed; 0 failed; 0 ignored;' "$log"
  log="$capture/macro-oracles-$version.log"
  VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$checker" \
    cargo test --locked --profile ci -p vize --test integration -- \
    check_template_emit_cli:: check_undefined_default_props_cli:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 14 passed; 0 failed; 0 ignored;' "$log"
  log="$capture/editor-actions-$version.log"
  VIZE_TEST_TSGO_PATH="$checker" VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$checker" \
    cargo test --locked --profile ci -p vize_language_server --lib -- \
    ide::diagnostics::editor_source_action_tests::organize_imports_ \
    ide::diagnostics::editor_source_action_tests::fix_all_edits_only_authored_script_text \
    ide::native_code_actions::tests::native_source_actions_only_map_the_advertised_typescript_kinds \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 4 passed; 0 failed; 0 ignored;' "$log"
done
sha256sum "$VIZE_TEST_CONTENT_MAPPER_TSGO" > "$capture/compiler.sha256"
(
  export CORSA_PATH="$VIZE_TEST_CONTENT_MAPPER_TSGO"
  export VIZE_TEST_REQUIRE_TSGO=1
  cargo test --locked --profile ci -p vize_typechecker --lib -- \
    batch::type_checker::tests::recent_issues::authored_prop_types::checked_props_print_in_authored_terms \
    --exact --nocapture --color never 2>&1 | tee "$capture/authored.log"
  grep -Fq 'authored props compared both complete diagnostic vectors' "$capture/authored.log"
  cargo test --locked --profile ci -p vize --test integration -- \
    content_mapper_tsgo_cli::authored_prop_types:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$capture/authored-cli.log"
  grep -Fq 'authored props checked 12 open and 13 strict rows' "$capture/authored-cli.log"
  grep -Fq 'test result: ok. 3 passed; 0 failed; 0 ignored;' "$capture/authored-cli.log"
  if grep -Fq 'skipping' "$capture/authored-cli.log"; then exit 1; fi
)
(
  export CORSA_PATH="$VIZE_TEST_CONTENT_MAPPER_TSGO"
  export VIZE_TEST_TSGO_PATH="$CORSA_PATH"
  export VIZE_TEST_REQUIRE_TSGO=1
  cargo test --locked --profile ci -p vize --test integration -- \
    check_jsx_component_contract_cli::javascript_modes:: \
    check_native_lsp_jsx_javascript_modes:: \
    content_mapper_tsgo_cli::jsx_javascript_modes:: \
    check_vue_javascript_modes_cli:: \
    content_mapper_tsgo_cli::vue_javascript_modes:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$capture/javascript-modes.log"
  grep -Fq 'test result: ok. 9 passed; 0 failed; 0 ignored;' "$capture/javascript-modes.log"
  if grep -Fq 'skipping' "$capture/javascript-modes.log"; then exit 1; fi
)
cp "$RUNNER_TEMP/tanstack-slot-14824/package-lock.json" "$capture/"
cargo test --locked --profile ci -p vize --test integration -- \
  content_mapper_tsgo_editor_accuracy:: \
  content_mapper_tsgo_cli::runtime_null_use:: \
  content_mapper_tsgo_cli::imported_ref_slots:: \
  content_mapper_tsgo_cli::tanstack_cell_context_slots:: \
  content_mapper_tsgo_cli::relative_sibling_slots:: \
  content_mapper_tsgo_cli::union_props_instance:: \
  --nocapture --color never --test-threads=1 2>&1 | tee "$capture/consumers.log"
grep -Fq 'runtime-null-use-14812-actual-packets 20' "$capture/consumers.log"
grep -Fq 'imported-ref-slots-14815-actual-packets 22' "$capture/consumers.log"
grep -Fq 'tanstack-cell-context-slots-14824-actual-packets 24' "$capture/consumers.log"
grep -Fq 'relative-sibling-slots-14835-actual-packets 20' "$capture/consumers.log"
grep -Fq 'test result: ok. 8 passed; 0 failed; 0 ignored;' "$capture/consumers.log"
if grep -Fq 'skipping' "$capture/consumers.log"; then exit 1; fi
for runtime in "$VIZE_TEST_CONTENT_MAPPER_TSGO" "$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc"; do
  version="$("$runtime" --version)"
  log="$capture/prop-intersections-$version.log"
  VIZE_TEST_TSGO_PATH="$runtime" CORSA_PATH="$runtime" VIZE_TEST_REQUIRE_TSGO=1 \
    cargo test --locked --profile ci -p vize_typechecker --lib -- \
      recent_issues::component_input_props_display:: \
      recent_issues::component_prop_regressions::fallthrough_unknown_attrs:: \
      recent_issues::component_prop_regressions::generic_emit_guard:: \
      recent_issues::content_mapper_musea_art:: \
      recent_issues::fallthrough_known_attributes:: \
      recent_issues::generic_constructor_missing_props:: \
      recent_issues::generic_fallthrough_key_witness:: \
      recent_issues::generic_inherit_attrs_open_tail:: \
      recent_issues::required_default_props:: \
      --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 16 passed; 0 failed; 0 ignored;' "$log"
  if grep -Fq 'skipping' "$log"; then exit 1; fi
  log="$capture/variadic-$version.log"
  CORSA_PATH="$runtime" TSGO_PATH="$runtime" cargo test --locked --profile ci -p vize_linter --lib -- \
    linter::native_type_aware::tests::typescript_parity::upstream_872_conformance_b::listed_conformance_cases_match_the_immutable_upstream_oracle \
    --exact --nocapture --color never 2>&1 | tee "$log"
  grep -Fq 'native-conformance-b checked 79 cases' "$log"
  grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$log"
done
