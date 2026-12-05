#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/profile-actual-lsp.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
test "$(git rev-parse HEAD)" = da1acecd0db53577d07716b8b16744c243f80cc2
node --test tests/tooling/lsp-resource-sampler.test.ts tests/tooling/lsp-resource-corpus.test.ts tests/tooling/lsp-resource-cancellation.test.ts tests/tooling/lsp-resource-finalize.test.ts
cargo build --profile ci-opt -p vize --features profiling --message-format=json-render-diagnostics > "${RUNNER_TEMP}/lsp-alloc-build.jsonl"
git rev-parse HEAD > "${RUNNER_TEMP}/lsp-alloc-source.txt"
rustc -Vv > "${RUNNER_TEMP}/lsp-alloc-rustc.txt"
sha256sum target/ci-opt/vize > "${RUNNER_TEMP}/lsp-alloc-image.txt"
timeout --signal=TERM --kill-after=30s 35m vp exec node tools/support/compat/davinci/lsp-resources.ts \
  --server target/ci-opt/vize \
  --build 'ci-opt profiling: thin LTO, 16 CGUs; diagnostic overhead, not shipping speed' \
  --files 10000 --warm-providers 16 --runs 1 --idle-seconds 60 \
  --profile-json-dir "${RUNNER_TEMP}/lsp-alloc-profiles" \
  --out "${RUNNER_TEMP}/lsp-alloc-resource.json"
