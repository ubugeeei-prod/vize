#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/collect-lsp-software.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
test "$(git rev-parse HEAD)" = 6d360b2f024d3a22d153973e9bbb3e13970d99d6
node "${VIZE_CI_FILES}/collect-lsp-software.mjs"
