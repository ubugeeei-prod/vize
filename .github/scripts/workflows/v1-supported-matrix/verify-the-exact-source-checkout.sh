#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/verify-the-exact-source-checkout.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
