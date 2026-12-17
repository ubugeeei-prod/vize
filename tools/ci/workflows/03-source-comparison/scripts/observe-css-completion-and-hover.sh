#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-source-comparison/scripts/observe-css-completion-and-hover.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
css_base_dir=base
if [[ "$BENCHMARK_CSS_BASE_SHA" != "$BENCHMARK_BASE_SHA" ]]; then
  css_base_dir=css-base
fi
node head/tools/benchmarks/scripts/css-documentation.ts \
  "$GITHUB_WORKSPACE/$css_base_dir/target/ci-opt/vize" \
  "$GITHUB_WORKSPACE/head/target/ci-opt/vize" \
  "$BENCHMARK_CSS_BASE_SHA" \
  "$BENCHMARK_HEAD_SHA" \
  "$GITHUB_WORKSPACE/css-documentation-observations.json"
