#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-js-checks/lint-fresco-napi-call-sites-and-test-corpus.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo clippy --locked --profile ci -p vize_tui --features napi --lib -- -D warnings
cargo clippy --locked --profile ci -p vize_tui --lib --tests -- -D warnings
