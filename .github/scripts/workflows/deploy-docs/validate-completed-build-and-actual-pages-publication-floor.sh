#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/deploy-docs/validate-completed-build-and-actual-pages-publication-floor.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
# Preserve trusted main validators when the completed source is older.
validator="$RUNNER_TEMP/docs-deployment/compat/github"
mkdir -p "$validator" "$RUNNER_TEMP/docs-deployment/archive"
cp .x/support/compat/github/docs-deployment-*.ts "$validator/"
cp .x/support/archive/tar.ts .x/support/archive/zip.ts "$RUNNER_TEMP/docs-deployment/archive/"
vp node "$validator/docs-deployment-entry.ts" prepare
