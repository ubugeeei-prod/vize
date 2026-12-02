#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-source-comparison/scripts/verify-glyph-source-parity.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node head/tools/benchmarks/scripts/glyph-source-parity.ts \
  "$GITHUB_WORKSPACE/head" \
  "$GITHUB_WORKSPACE/base/target/ci-opt/vize" \
  "$GITHUB_WORKSPACE/head/target/ci-opt/vize" \
  "$BENCHMARK_BASE_SHA" \
  "$BENCHMARK_HEAD_SHA" \
  "$GITHUB_WORKSPACE/glyph-source-parity.json"
