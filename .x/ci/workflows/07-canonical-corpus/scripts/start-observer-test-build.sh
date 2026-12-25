#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-canonical-corpus/scripts/start-observer-test-build.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
nohup node .x/support/compat/github/canonical-corpus-shards.ts prebuild "$OBSERVER" > "$RUNNER_TEMP/canonical-prebuild.log" 2>&1 &
