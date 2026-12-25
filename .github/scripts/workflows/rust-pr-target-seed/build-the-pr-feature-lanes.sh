#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/rust-pr-target-seed/build-the-pr-feature-lanes.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test -p vize_parser --features native-lex-parity,legacy --lib --test markup_lex_parity --no-run
cargo test -p vize_ir_l1 --features legacy-differential --test surface_corpus --no-run
