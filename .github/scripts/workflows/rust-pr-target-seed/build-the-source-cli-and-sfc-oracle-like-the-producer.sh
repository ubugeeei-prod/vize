#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/rust-pr-target-seed/build-the-source-cli-and-sfc-oracle-like-the-producer.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo build --profile ci -p vize && cargo build --profile ci -p vize_compiler_sfc --example cli_build_result_oracle
