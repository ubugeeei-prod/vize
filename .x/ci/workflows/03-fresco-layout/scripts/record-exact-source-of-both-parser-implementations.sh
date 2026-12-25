#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-fresco-layout/scripts/record-exact-source-of-both-parser-implementations.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
[[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$(git rev-parse HEAD)" == "$HEAD_SHA" ]]
echo "BASE_SHA=$HEAD_SHA" >> "$GITHUB_ENV"
