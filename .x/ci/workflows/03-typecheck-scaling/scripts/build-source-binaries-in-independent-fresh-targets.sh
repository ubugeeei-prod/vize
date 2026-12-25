#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-scaling/scripts/build-source-binaries-in-independent-fresh-targets.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
for role in base head; do
  target="$RUNNER_TEMP/paired-scaling-$role-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
  node driver/.x/benchmarks/scripts/pr-performance-build.ts \
    --source-root "$GITHUB_WORKSPACE/$role" --target-dir "$target" \
    --binary "$target/ci-opt/vize" --role "$role" \
    --receipt "$GITHUB_WORKSPACE/paired-scaling/build/$role.json"
done
