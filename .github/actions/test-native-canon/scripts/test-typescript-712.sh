#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-typescript-712.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
capture="$VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR"
mkdir -p "$capture"
test -x "$CORSA_PATH"
node .x/support/github/check-recorded-sha256.ts tests/_fixtures/differential/typechecker/snapshot-source-text/protocol10-712.sha256
sha256sum "$CORSA_PATH" | tee "$capture/compiler.sha256"
cargo test --locked --profile ci -p vize_typechecker -p vize_typechecker_client --lib typescript_712_ -- --ignored --nocapture --color never --test-threads=1 | tee "$capture/tests.log"
grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$capture/tests.log"
grep -Fq 'test result: ok. 2 passed; 0 failed; 0 ignored;' "$capture/tests.log"
test -s "$capture/whole-snapshot-source.json"
test -s "$capture/compiler-kinds/provider.json"
# The genuine ref and JSDoc cases import the locked Vue types from docs.
node .x/support/github/vp-install.ts --filter vize-workspace --filter './docs...' --filter './ffi/node...' --filter './ui/core...' --filter './tests...'
for checker in "$CORSA_PATH" "$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc"; do
  runtime="$(realpath "$checker")"
  version="$("$runtime" --version)"
  log="$capture/legacy-projects-$version.log"
  VIZE_LEXICAL_DOLLAR_CAPTURE_DIR="$capture/legacy-$version/lexical-dollar-slots" \
  VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR="$capture/legacy-$version" VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$runtime" \
    cargo test --locked --profile ci -p vize_typechecker -p vize_typechecker_client --lib -- \
      batch::type_checker::tests::recent_issues::legacy_external_component_props:: \
      batch::type_checker::tests::recent_issues::legacy_js_mixin_receiver:: \
      batch::type_checker::tests::recent_issues::lexical_dollar_slots:: \
      absent_call_generic_argument_and_wrong_receiver_keep_their_complete_errors \
      attached_project_tracks_an_unsaved_return_type_and_its_repair \
    native_first_materialized_editor_matches_existing_activation_and_delta \
      --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 7 passed; 0 failed; 0 ignored;' "$log"
  grep -Fq 'test result: ok. 2 passed; 0 failed; 0 ignored;' "$log"
  log="$capture/nested-session-$version.log"
  CORSA_PATH="$runtime" cargo test --locked --profile ci -p vize_typechecker --lib -- \
    batch::executor::tests::nested_generated_config:: --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' "$log"
  log="$capture/check-cli-$version.log"
  CORSA_PATH="$runtime" cargo test --locked --profile ci -p vize --test integration -- \
    check_checker_give_ups_cli:: check_nested_tsconfig_cli:: \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 2 passed; 0 failed; 0 ignored;' "$log"
  log="$capture/editor-project-$version.log"
  CORSA_PATH="$runtime" cargo test --locked --profile ci -p vize_typechecker_session --test native_vue_check -- \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 12 passed; 0 failed; 0 ignored;' "$log"
  if grep -Fq 'skipping' "$log"; then exit 1; fi
  log="$capture/fix-history-$version.log"
  CORSA_PATH="$runtime" VIZE_TEST_TSGO_PATH="$runtime" \
    cargo test --locked --profile ci -p vize_typechecker --test fix_history_diagnostics -- \
      content_mapper_musea_art_project_preserves_bound_component_diagnostics \
      defaulted_required_props_stay_optional_for_the_parent \
      custom_properties_resolve_on_the_template_instance \
      fix_history_cases::ast_prop_interface_fields_1394::local_prop_interface_fields_resolve_through_the_ast \
      fix_history_cases::check_unknown_props_config_4918::unknown_component_props_follow_vue_compiler_options \
      fix_history_cases::define_model_props_emits_1133::define_model_contributes_props_and_update_emits \
      fix_history_cases::generic_component_global_attrs::generic_closed_component_accepts_global_html_attrs \
      fix_history_cases::imported_intersection_template_props_941::imported_intersection_props_are_exposed_to_templates \
      fix_history_cases::nuxt2_setup_spread_instance_global_3698::setup_return_spread_supplies_dollar_name_without_instance_global_redeclaration \
      fix_history_cases::options_api_method_body_anchors_3596::options_api_method_diagnostics_anchor_on_authored_script_bytes \
      fix_history_cases::options_unknown_template_instance_3903::options_api_unknown_template_names_resolve_on_the_public_instance \
      fix_history_cases::options_setup_spread_bindings_2005::options_setup_return_spread_bindings_reach_the_template \
      fix_history_cases::options_template_literal_bindings_3086::options_api_template_literals_are_not_bindings \
      fix_history_cases::required_camel_case_props_3791::required_camel_case_props_stay_required \
      fix_history_cases::strict_html_fallthrough_literal_dedup_4992::strict_unknown_props_accept_html_attrs_and_report_widened_literals_once \
      fix_history_cases::tsx_sfc_component_props_5962::tsx_catch_all_emits_reserved_props_and_union_components \
      fix_history_cases::whole_props_checker_bounds_3634::whole_props_checks_target_the_unmodified_child_props \
      fix_history_cases::with_defaults_macro_inference_5763::with_defaults_macro_inference_matches_vue_readonly_semantics \
      implicit_art_component_reports_the_same_prop_errors_as_an_explicit_import \
      misskey_generated_inference_probes_preserve_authored_diagnostics \
      required_props_keep_exact_unicode_diagnostics \
      --exact --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 21 passed; 0 failed; 0 ignored;' "$log"
  if grep -Fq 'skipping' "$log"; then exit 1; fi
done
