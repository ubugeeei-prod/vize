#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/rust-pr-target-seed/build-the-merge-queue-workspace-producer.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo clippy --workspace --profile ci -- -D warnings -D clippy::wildcard_imports
cargo test --workspace --profile ci --no-run
