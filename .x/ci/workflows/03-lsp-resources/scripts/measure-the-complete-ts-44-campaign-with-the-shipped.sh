#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-lsp-resources/scripts/measure-the-complete-ts-44-campaign-with-the-shipped.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rust-script .x/commands/next/resource-budgets.rs \
  --measure \
  --preset linux-x64-ci \
  --runs 3 \
  --keystrokes 20 \
  --idle-seconds 60 \
  --server target/x86_64-unknown-linux-gnu/release/vize-lsp \
  --out "${RUNNER_TEMP}/release-resource.json"
