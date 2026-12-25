#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-build-cache/read-the-version-the-next-release-stamps.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
version=$(node .x/support/release/release/main.ts next)
printf 'version=%s\n' "$version" >> "$GITHUB_OUTPUT"
