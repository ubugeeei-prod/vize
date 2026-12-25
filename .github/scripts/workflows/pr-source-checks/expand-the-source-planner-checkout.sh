#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-source-checks/expand-the-source-planner-checkout.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
git sparse-checkout set --no-cone --stdin < .github/source-plan-sparse-checkout
