#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-lsp/scripts/require-rust-completion-regressions.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -o pipefail
unset VIZE_TEST_DISABLE_TSGO
test "$VIZE_TEST_REQUIRE_TSGO" = "1"
evidence="$RUNNER_TEMP/native-lsp/rust-completions"
mkdir -p "$evidence"
cargo test --locked --profile ci -p vize_language_server --lib lowercase_setup -- --color never 2>&1 | tee "$evidence/lowercase-setup.log"
grep -Fxq 'test ide::definition::component_import::native_target::tests::native_lowercase_setup_tag_uses_the_import_without_shadowing_platform_tags ... ok' "$evidence/lowercase-setup.log"
grep -Fxq 'test ide::completion::template::component_cache::overlay_tests::lowercase_setup_prop_observes_unsaved_child_only_for_a_value_import ... ok' "$evidence/lowercase-setup.log"
cargo test --locked --profile ci -p vize_language_server --lib \
  ide::completion::component_member_visibility_tests:: -- --color never --test-threads=4 \
  2>&1 | tee "$evidence/binding-origins.log"
grep -Fxq 'test ide::completion::component_member_visibility_tests::script_completion_hides_owned_globals_and_preserves_authored_shadowing ... ok' "$evidence/binding-origins.log"
grep -Fxq 'test ide::completion::component_member_visibility_tests::non_file_script_completion_preserves_authored_and_foreign_origins ... ok' "$evidence/binding-origins.log"
cargo test --locked --profile ci -p vize_language_server --lib \
  ide::completion::literal_context::tests::native:: -- --color never --test-threads=4 \
  2>&1 | tee "$evidence/literal-responses.log"
grep -Fxq 'test ide::completion::literal_context::tests::native::the_pinned_component_prop_response_is_complete ... ok' "$evidence/literal-responses.log"
cargo test --locked --profile ci -p vize_language_server --lib dynamic_is_rename -- --color never 2>&1 | tee "$evidence/dynamic-is-rename.log"
grep -Fxq 'test ide::rename::corsa_tests::dynamic_is::dynamic_is_rename_preserves_the_builtin_component_tags ... ok' "$evidence/dynamic-is-rename.log"
