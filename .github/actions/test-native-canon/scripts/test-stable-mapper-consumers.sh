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
sha256sum "$VIZE_TEST_CONTENT_MAPPER_TSGO" > "$capture/compiler.sha256"
(
  export CORSA_PATH="$VIZE_TEST_CONTENT_MAPPER_TSGO"
  export VIZE_TEST_REQUIRE_TSGO=1
  cargo test --locked --profile ci -p vize_canon --lib -- \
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
cp "$RUNNER_TEMP/tanstack-slot-14824/package-lock.json" "$capture/"
cargo test --locked --profile ci -p vize --test integration -- \
  content_mapper_tsgo_editor_accuracy:: \
  content_mapper_tsgo_cli::runtime_null_use_14812:: \
  content_mapper_tsgo_cli::imported_ref_slots_14815:: \
  content_mapper_tsgo_cli::tanstack_cell_context_slots_14824:: \
  content_mapper_tsgo_cli::relative_sibling_slots_14835:: \
  --nocapture --color never --test-threads=1 2>&1 | tee "$capture/consumers.log"
grep -Fq 'runtime-null-use-14812-actual-packets 20' "$capture/consumers.log"
grep -Fq 'imported-ref-slots-14815-actual-packets 22' "$capture/consumers.log"
grep -Fq 'tanstack-cell-context-slots-14824-actual-packets 24' "$capture/consumers.log"
grep -Fq 'relative-sibling-slots-14835-actual-packets 20' "$capture/consumers.log"
grep -Fq 'test result: ok. 7 passed; 0 failed; 0 ignored;' "$capture/consumers.log"
if grep -Fq 'skipping' "$capture/consumers.log"; then exit 1; fi
