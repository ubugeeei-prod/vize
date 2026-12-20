#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-stable-mapper-consumers.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
capture="$RUNNER_TEMP/native-snapshot-source/stable-mapper"
mkdir -p "$capture"
test -x "$VIZE_TEST_CONTENT_MAPPER_TSGO"
test -f "$VIZE_TEST_TANSTACK_TABLE_CORE/package.json"
sha256sum --check tests/_fixtures/differential/typechecker/snapshot-source-text/protocol10-712.sha256
test "$("$VIZE_TEST_CONTENT_MAPPER_TSGO" --version)" = "Version 7.1.2"
for checker in "$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc" "$VIZE_TEST_CONTENT_MAPPER_TSGO"; do
  version="$("$checker" --version)"
  log="$capture/editor-actions-$version.log"
  VIZE_TEST_TSGO_PATH="$checker" VIZE_TEST_REQUIRE_TSGO=1 CORSA_PATH="$checker" \
    cargo test --locked --profile ci -p vize_maestro --lib -- \
    ide::diagnostics::editor_source_action_tests::organize_imports_ \
    ide::diagnostics::editor_source_action_tests::fix_all_edits_only_authored_script_text \
    ide::native_code_actions::tests::native_source_actions_only_map_the_advertised_typescript_kinds \
    --nocapture --color never --test-threads=1 2>&1 | tee "$log"
  grep -Fq 'test result: ok. 4 passed; 0 failed; 0 ignored;' "$log"
done
sha256sum "$VIZE_TEST_CONTENT_MAPPER_TSGO" > "$capture/compiler.sha256"
cp "$RUNNER_TEMP/tanstack-slot-14824/package-lock.json" "$capture/"
cargo test --locked --profile ci -p vize --test integration -- \
  content_mapper_tsgo_editor_accuracy:: \
  content_mapper_tsgo_cli::runtime_null_use:: \
  content_mapper_tsgo_cli::imported_ref_slots:: \
  content_mapper_tsgo_cli::tanstack_cell_context_slots:: \
  content_mapper_tsgo_cli::relative_sibling_slots:: \
  --nocapture --color never --test-threads=1 2>&1 | tee "$capture/consumers.log"
grep -Fq 'runtime-null-use-14812-actual-packets 20' "$capture/consumers.log"
grep -Fq 'imported-ref-slots-14815-actual-packets 22' "$capture/consumers.log"
grep -Fq 'tanstack-cell-context-slots-14824-actual-packets 24' "$capture/consumers.log"
grep -Fq 'relative-sibling-slots-14835-actual-packets 20' "$capture/consumers.log"
grep -Fq 'test result: ok. 7 passed; 0 failed; 0 ignored;' "$capture/consumers.log"
if grep -Fq 'skipping' "$capture/consumers.log"; then exit 1; fi
