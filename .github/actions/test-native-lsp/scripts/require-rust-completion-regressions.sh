#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-lsp/scripts/require-rust-completion-regressions.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -o pipefail
unset VIZE_TEST_DISABLE_TSGO
test "$VIZE_TEST_REQUIRE_TSGO" = "1"
evidence="$RUNNER_TEMP/native-lsp/rust-completions"
mkdir -p "$evidence"
cargo test --locked --profile ci -p vize_maestro --lib \
  ide::completion::component_member_visibility_tests:: -- --color never --test-threads=4 \
  2>&1 | tee "$evidence/binding-origins.log"
grep -Fxq 'test ide::completion::component_member_visibility_tests::script_completion_hides_owned_globals_and_preserves_authored_shadowing ... ok' "$evidence/binding-origins.log"
grep -Fxq 'test ide::completion::component_member_visibility_tests::non_file_script_completion_preserves_authored_and_foreign_origins ... ok' "$evidence/binding-origins.log"
cargo test --locked --profile ci -p vize_maestro --lib \
  ide::completion::literal_context::tests::native:: -- --color never --test-threads=4 \
  2>&1 | tee "$evidence/literal-responses.log"
grep -Fxq 'test ide::completion::literal_context::tests::native::the_pinned_component_prop_response_is_complete ... ok' "$evidence/literal-responses.log"
cargo test --locked --profile ci -p vize_maestro --lib dynamic_is_rename -- --color never 2>&1 | tee "$evidence/dynamic-is-rename.log"
grep -Fxq 'test ide::rename::corsa_tests::dynamic_is::dynamic_is_rename_preserves_the_builtin_component_tags ... ok' "$evidence/dynamic-is-rename.log"
