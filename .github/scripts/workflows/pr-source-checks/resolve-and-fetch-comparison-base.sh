#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-source-checks/resolve-and-fetch-comparison-base.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
comparison_base="$(node .x/support/compat/github/comparison-base.ts)"
if [[ ! "$comparison_base" =~ ^0+$ ]]; then
  # Only the two trees are compared, so the base needs no history.
  git fetch --no-tags --depth=1 origin "$comparison_base"
fi
