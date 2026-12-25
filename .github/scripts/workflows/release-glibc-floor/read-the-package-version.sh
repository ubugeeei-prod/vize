#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-glibc-floor/read-the-package-version.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node "$VIZE_CI_FILES/read-the-package-version.cjs" >> "$GITHUB_OUTPUT"
