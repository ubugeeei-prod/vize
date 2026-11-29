#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-typecheck-compare/scripts/corpus-validate-inputs.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ && "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
# One SHA twice is an A/A run of the corpus pair; owned pairs need two builds.
[[ "$OWNED_PAIR" != true || "$BASE_SHA" != "$HEAD_SHA" ]]
[[ "$VIZE_PAIR_DROP_OS_CACHES" == 0 || ( "$VIZE_PAIR_DROP_OS_CACHES" == 1 && "$OWNED_PAIR" == true ) ]]
[[ "$RUNS" =~ ^[1-9][0-9]?$ && "$CORPORA" =~ ^[a-z0-9,-]*$ ]]
