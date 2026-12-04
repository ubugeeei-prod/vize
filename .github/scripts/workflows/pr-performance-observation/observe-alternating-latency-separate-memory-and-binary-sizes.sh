#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/pr-performance-observation/observe-alternating-latency-separate-memory-and-binary-sizes.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
if ! command -v valgrind >/dev/null; then
  sudo apt-get update
  sudo apt-get install --yes --no-install-recommends valgrind
fi
node --test driver/tools/benchmarks/scripts/script-binding-instruction-study.test.ts
node driver/tools/benchmarks/scripts/pr-performance-observation.ts \
  --base-bin "$RUNNER_TEMP/pr-performance-base-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT/ci-opt/vize" \
  --head-bin "$RUNNER_TEMP/pr-performance-head-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT/ci-opt/vize" \
  --base-source "$BASE_SHA" --head-source "$HEAD_SHA" \
  --input-dir "$OBSERVATION_INPUT" --vue-dir "$OBSERVATION_VUE" \
  --corsa-path "$OBSERVATION_CORSA" --runs 5 --warmups 1 --instruction-study-blocks 4 \
  --out "$GITHUB_WORKSPACE/performance-observation/measurements" \
  --build-receipts "$GITHUB_WORKSPACE/performance-observation/build"
