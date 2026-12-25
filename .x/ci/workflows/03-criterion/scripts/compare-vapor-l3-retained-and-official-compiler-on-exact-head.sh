#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-criterion/scripts/compare-vapor-l3-retained-and-official-compiler-on-exact-head.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node head/.x/benchmarks/scripts/vapor-compiler-compare.ts \
  --head-sha "$HEAD_SHA" \
  --criterion "$GITHUB_WORKSPACE/head/target/criterion-ab-head.json" \
  --out "$GITHUB_WORKSPACE/vapor-compiler-comparison.json" \
  --summary "$GITHUB_WORKSPACE/vapor-compiler-comparison.md"
