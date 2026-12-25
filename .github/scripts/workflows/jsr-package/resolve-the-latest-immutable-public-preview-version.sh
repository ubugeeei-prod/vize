#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/jsr-package/resolve-the-latest-immutable-public-preview-version.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
echo "version=$(node .x/support/release/jsr/package.ts latest-public)" >> "$GITHUB_OUTPUT"
