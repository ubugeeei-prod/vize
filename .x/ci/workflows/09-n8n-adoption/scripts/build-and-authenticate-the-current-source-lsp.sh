#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/09-n8n-adoption/scripts/build-and-authenticate-the-current-source-lsp.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo build --profile ci -p vize && vp node tests/differential/build-receipt.ts
