#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-tool-comparison/scripts/generate-benchmark-input.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# The type-check job generates enough files that its selection, which leaves
# out the class-style template, reaches the requested count.
if [ "${VIZE_TOOL_BENCH_PART:-}" = typecheck ]; then
  node tools/benchmarks/scripts/generate.mjs --typecheck-files "$VIZE_TOOL_BENCH_CHECK_FILE_COUNT"
else
  node tools/benchmarks/scripts/generate.mjs "$VIZE_TOOL_BENCH_FILE_COUNT"
fi
