#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-browser-oracles/scripts/scoped-nesting-compile-current-source-and-retain-all-prior-scoped-css-oracles.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$HEAD_SHA"
cargo test --locked --profile ci -p vize_compiler_sfc --lib vite_plugin::css_scope:: -- --nocapture
cargo test --locked --profile ci -p vize_compiler_sfc --test scoped_nesting_specificity -- --nocapture
cargo test --locked --profile ci -p vize_compiler_sfc --test mixed_style_scope -- --nocapture
