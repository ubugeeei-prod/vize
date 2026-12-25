#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/real-project-matrix/record-linter-deletion-readiness-evidence.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node tests/differential/linter-deletion-recorder.ts "$FIXTURE_REPORT_DIR" && test -s "$FIXTURE_REPORT_DIR/linter-deletion-readiness.json"
