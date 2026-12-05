#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/pr-performance-observation/observe-alternating-latency-separate-memory-and-binary-sizes.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
tooling="$GITHUB_WORKSPACE/performance-observation/tooling"
mkdir -p "$tooling"
VIZE_PROCESS_CONTROL_OUT="$tooling/control" node --test driver/tools/benchmarks/scripts/process-resource-stat.test.ts driver/tools/benchmarks/scripts/script-binding-cpu-study.test.ts driver/tools/benchmarks/scripts/script-binding-latency-study.test.ts
rustc --version --verbose > "$tooling/rustc.txt"
rustc --edition=2024 -C opt-level=3 -C strip=symbols \
  driver/tools/benchmarks/observers/process-resource-supervisor.rs \
  -o "$tooling/process-resource-supervisor"
node driver/tools/benchmarks/scripts/pr-performance-observation.ts \
  --base-bin "$RUNNER_TEMP/pr-performance-base-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT/ci-opt/vize" \
  --head-bin "$RUNNER_TEMP/pr-performance-head-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT/ci-opt/vize" \
  --base-source "$BASE_SHA" --head-source "$HEAD_SHA" \
  --input-dir "$OBSERVATION_INPUT" --vue-dir "$OBSERVATION_VUE" \
  --corsa-path "$OBSERVATION_CORSA" --runs 5 --warmups 1 --process-cpu-pairs 12 \
  --process-supervisor "$tooling/process-resource-supervisor" \
  --out "$GITHUB_WORKSPACE/performance-observation/measurements" \
  --build-receipts "$GITHUB_WORKSPACE/performance-observation/build"
