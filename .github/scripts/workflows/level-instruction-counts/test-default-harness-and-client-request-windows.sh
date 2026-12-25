#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/level-instruction-counts/test-default-harness-and-client-request-windows.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked -p davinci_harness --lib
cargo test --locked -p davinci_harness --lib --features instruction-counts
