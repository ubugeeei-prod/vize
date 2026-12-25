#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-js-checks/explain-documentation-only-skip.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
echo 'JS package checks skipped because this PR changes no package, compiler, or unknown source paths.' >> "$GITHUB_STEP_SUMMARY"
