#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-source-comparison/scripts/write-job-summary.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cat benchmark-summary.md >> "$GITHUB_STEP_SUMMARY"
