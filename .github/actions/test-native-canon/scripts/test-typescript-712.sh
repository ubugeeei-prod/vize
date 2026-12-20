#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-typescript-712.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
capture="$VIZE_SNAPSHOT_SOURCE_CAPTURE_DIR"
mkdir -p "$capture"
test -x "$CORSA_PATH"
sha256sum --check tests/_fixtures/differential/typechecker/snapshot-source-text/protocol10-712.sha256
sha256sum "$CORSA_PATH" | tee "$capture/compiler.sha256"
cargo test --locked --profile ci -p vize_canon --lib typescript_712_ -- --ignored --nocapture --color never --test-threads=1 | tee "$capture/tests.log"
grep -Fq 'test result: ok. 3 passed; 0 failed; 0 ignored;' "$capture/tests.log"
test -s "$capture/whole-snapshot-source.json"
test -s "$capture/compiler-kinds/provider.json"
