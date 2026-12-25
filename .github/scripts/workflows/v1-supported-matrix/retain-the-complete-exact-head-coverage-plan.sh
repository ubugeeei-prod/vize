#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/retain-the-complete-exact-head-coverage-plan.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
mkdir -p .qualification
node .x/commands/release/v1-exact-candidate.ts plan \
  --candidate "$SOURCE_SHA" \
  --output .qualification/v1-exact-candidate-plan.json
