#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-code-runs/scripts/run-native-tests.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
"$RUNNER_TEMP/code-run-tests" --nocapture
