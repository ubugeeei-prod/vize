#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/cut-release-candidate.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/release/release/main.ts cut ${RELEASE_VERSION:+"$RELEASE_VERSION"}
