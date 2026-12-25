#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-canon/scripts/install-locked-vue-dependency-and-pinned-syntax-corpus.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
node .x/support/github/vp-install.ts --filter './builders/vite...' --filter './cli/npm/vize...'
node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus
