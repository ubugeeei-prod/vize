#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-jsr/channel.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/release/jsr/package.ts channel >> "$GITHUB_OUTPUT"
