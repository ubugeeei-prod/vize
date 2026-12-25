#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-babel/scripts/check-actual-packed-babel-7-and-8-esm-and-commonjs-consumers.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
export VIZE_BABEL_PACKED_PLUGIN=$(find "$RUNNER_TEMP/babel-plugin/packed" -maxdepth 1 -name '*.tgz' -print -quit)
node ffi/node/scripts/test-preparation.mjs node --test builders/babel/test/packed-hosts.test.ts
