#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-lsp-resources/scripts/record-the-measured-binary-and-build-identity-2.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp exec node .x/support/compat/next/lsp-build-identity.ts target/x86_64-unknown-linux-gnu/release/vize-lsp release "${RUNNER_TEMP}/release-build.jsonl" "${RUNNER_TEMP}/release-build-identity.json"
