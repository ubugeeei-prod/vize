#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-canonical-corpus/scripts/select-and-hydrate-full-fixture-corpus.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -o pipefail
node .x/support/compat/fixtures/davinci-dom-corpus-workflow.ts hydrate 2>&1 | tee real-project-davinci-dom-corpus/initial-hydration.log
node .x/support/compat/github/canonical-corpus-observer.mjs rehydrate
