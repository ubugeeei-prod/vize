#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-lsp-resources/scripts/record-the-measured-binary-and-build-identity.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp exec node .x/support/compat/next/lsp-build-identity.ts target/ci-opt/vize-lsp ci-opt "${RUNNER_TEMP}/resource-build.jsonl" "${RUNNER_TEMP}/resource-build-identity.json"
