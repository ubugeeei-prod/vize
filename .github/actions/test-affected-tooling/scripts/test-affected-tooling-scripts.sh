#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-affected-tooling/scripts/test-affected-tooling-scripts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/ci/commands/verify-tool-layout.ts && node .x/support/compat/github/run-tooling-tests.mjs
