#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-turbopack/scripts/check-authored-positions-and-existing-rspack-behavior.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
mkdir -p "$VIZE_TURBOPACK_ARTIFACTS"
node --test tests/tooling/turbopack-workflow.test.ts builders/turbopack/test/consumer-packaging.test.mjs
node --test builders/turbopack/src/*.test.ts builders/shared/*.test.ts builders/rspack/src/shared/source-map.test.ts builders/rspack/src/shared/output.test.ts builders/rspack/src/shared/hotReload.test.ts | tee "$VIZE_TURBOPACK_ARTIFACTS/source-unit.tap"
