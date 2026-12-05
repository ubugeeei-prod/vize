#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/build-lsp-software.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
mkdir -p "${RUNNER_TEMP}/lsp-cpu-clock"
test "$(git rev-parse HEAD)" = 6d360b2f024d3a22d153973e9bbb3e13970d99d6
node --test tests/tooling/typecheck-profile.test.ts tests/tooling/lsp-resource-sampler.test.ts tests/tooling/lsp-resource-finalize.test.ts
date -u +%Y-%m-%dT%H:%M:%SZ > "${RUNNER_TEMP}/lsp-cpu-clock/build-start.txt"
cargo build --profile ci-opt -p vize --config 'profile.ci-opt.package.vize.strip="none"' --message-format=json-render-diagnostics > "${RUNNER_TEMP}/lsp-cpu-clock/build.jsonl"
date -u +%Y-%m-%dT%H:%M:%SZ > "${RUNNER_TEMP}/lsp-cpu-clock/build-end.txt"
