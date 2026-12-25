#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/full-qualification/clippy.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo clippy --workspace -- -D warnings -D clippy::wildcard_imports && cargo clippy -p vize_language_server --tests -- -D warnings && node .x/ci/commands/github/check-maestro-feature-contract.ts && node .x/ci/commands/check-workspace-lints.ts --check && node .x/ci/commands/check-skeleton-todos.ts --check
