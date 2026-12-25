#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/check-vize-apps/scripts/build-vize-cli.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo build --profile ci -p vize && vp exec node tests/differential/build-receipt.ts
