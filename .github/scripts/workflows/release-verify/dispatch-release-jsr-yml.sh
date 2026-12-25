#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-verify/dispatch-release-jsr-yml.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
gh workflow run release-jsr.yml --repo "$GITHUB_REPOSITORY" --ref main \
  -f version="$JSR_VERSION" -f source_sha="$JSR_SOURCE"
