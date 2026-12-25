#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-lsp-vs-volar/scripts/plan.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
args=()
for id in $FIXTURES; do args+=(--fixture "$id"); done
# Assigned first, so an unknown fixture fails this step instead of planning nothing.
jobs=$(node .x/benchmarks/scripts/lsp-vs-volar.ts --plan "${args[@]}")
echo "jobs=$jobs" >> "$GITHUB_OUTPUT"
