#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-source-checks/require-every-selected-tooling-worker.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
echo "selected=$SELECTED cli=$CLI workers=$WORKERS"
[[ "$CLI" == success ]]
if [[ "$SELECTED" == true ]]; then [[ "$WORKERS" == success ]]
else [[ "$SELECTED" == false && "$WORKERS" == skipped ]]; fi
