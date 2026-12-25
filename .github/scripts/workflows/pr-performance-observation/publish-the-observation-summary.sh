#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-performance-observation/publish-the-observation-summary.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if [[ -f performance-observation/measurements/summary.md ]]; then
  cat performance-observation/measurements/summary.md >> "$GITHUB_STEP_SUMMARY"
else
  printf '%s\n' '### PR performance observation' '' 'No qualified comparison was produced. Inspect the failed measurement/build step and retained evidence; this is not a performance improvement.' >> "$GITHUB_STEP_SUMMARY"
fi
