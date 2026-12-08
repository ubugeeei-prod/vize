#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-tool-comparison/scripts/compare-vize-with-existing-tools.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# The type-check job measures only the type check; the workload job measures
# everything else, so tool-benchmark-merge joins disjoint surfaces.
tasks="${VIZE_TOOL_BENCH_TASKS:-compile,large,lint,fmt,check,vite,vite-dev,nuxt,musea}"
case "${VIZE_TOOL_BENCH_PART:-}" in
  typecheck) tasks=check ;;
  tools) tasks="$(printf '%s\n' "$tasks" | tr ',' '\n' | grep -vx check | paste -sd, -)" ;;
esac
# Vite builds run inside this harness process, and 5,000-SFC builds for both
# plugins outgrow Node's default heap. The flag only sizes this process's
# heap; the tools it spawns keep their own defaults.
node --max-old-space-size=16384 tools/benchmarks/scripts/compare-tools.mjs \
  --input tools/benchmarks/scripts/__in__ \
  --vize-bin target/release/vize \
  --runs "$VIZE_TOOL_BENCH_RUNS" \
  --warmups "$VIZE_TOOL_BENCH_WARMUPS" \
  --check-file-count "$VIZE_TOOL_BENCH_CHECK_FILE_COUNT" \
  --vite-file-count "$VIZE_TOOL_BENCH_VITE_FILE_COUNT" \
  --nuxt-file-count "$VIZE_TOOL_BENCH_NUXT_FILE_COUNT" \
  --musea-file-count "$VIZE_TOOL_BENCH_MUSEA_FILE_COUNT" \
  --large-blocks "$VIZE_TOOL_BENCH_LARGE_BLOCKS" \
  --tasks "$tasks" \
  --runner-label "blacksmith-32vcpu-ubuntu-2404" \
  --commit "${VIZE_BENCHMARK_REVISION}" \
  --ref "$VIZE_BENCH_REF" \
  --repository "${GITHUB_REPOSITORY}" \
  --run-url "${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}" \
  --out tool-benchmark-summary.md \
  --json tool-benchmark-results.json \
  --doc performance-blacksmith.md
