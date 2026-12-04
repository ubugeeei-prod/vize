#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/08-rspack/scripts/src-ranges-test-tsrx-rust-boundaries.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
cargo check --locked --profile ci -p vize_l4 --no-default-features
cargo test --locked --profile ci -p vize_l4 --features typescript,retained-tsrx --lib lang::tsrx
cargo test --locked --profile ci -p vize_l4 --features typescript --lib write::source_map::partial
cargo test --locked --profile ci -p vize_l4 --features typescript --lib write::document::partial
cargo test --locked --profile ci -p vize_l4 --features typescript,retained-tsrx --test tsrx_dom --test tsrx_retained
cargo test --locked --profile ci -p vize_vitrine --lib napi::tsrx
cargo test --locked --profile ci -p vize --bin vize erased_modules_equal_the_script_erasure_of_their_typescript_output
