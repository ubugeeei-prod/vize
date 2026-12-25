#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/04-typechecker-native-phases/scripts/verify-the-original-l1-corpus-and-referenced-javascript-contracts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
cd "$NATIVE_PHASE_SOURCE_ROOT"
unset VIZE_TEST_DISABLE_TSGO
cargo test --locked --profile ci -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_lowering_corpus -- --nocapture
cargo test --locked --profile ci -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_dom_corpus -- --nocapture
cargo test --locked --profile ci -p vize_ir_l1_to_l2 --features legacy-differential --test davinci_remarks_corpus -- --nocapture
VIZE_TEST_REQUIRE_TSGO=1 cargo test --locked --profile ci -p vize --test integration -- check_allowjs_imports_cli::referenced_projects_apply_allowjs_to_explicit_and_default_checks --nocapture
