#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/08-rspack/scripts/src-ranges-test-tsrx-dist-loader.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
vp run --filter @vizejs/rspack-plugin build
node npm/native/scripts/test-preparation.mjs node --test npm/builder/rspack/src/tsrx.test.ts
