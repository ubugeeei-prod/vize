#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/pr-js-checks/activate-ui-patina-input-evidence-and-check.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node npm/ui/scripts/source-quality/evidence-activation.ts
node .github/actions/test-js-packages-with-history/native-fault-evidence.ts --ui-conformance
