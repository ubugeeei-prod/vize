#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-tool-comparison/scripts/merge-benchmark-parts.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
scales=()
for dir in tool-benchmark-scales/tool-benchmark-typecheck-*; do
  [ -f "$dir/tool-benchmark-results.json" ] && scales+=(--scale "$dir/tool-benchmark-results.json")
done
node tools/benchmarks/scripts/merge-tool-benchmark-parts.ts \
  --tools tool-benchmark-tools/tool-benchmark-results.json \
  --typecheck tool-benchmark-typecheck/tool-benchmark-results.json \
  "${scales[@]}" \
  --json tool-benchmark-results.json \
  --out tool-benchmark-summary.md \
  --doc performance-blacksmith.md
cp tool-benchmark-tools/vue-tsc-feature-audit.json vue-tsc-feature-audit.json
cat tool-benchmark-summary.md >> "$GITHUB_STEP_SUMMARY"
