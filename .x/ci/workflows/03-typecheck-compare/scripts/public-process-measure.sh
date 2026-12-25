#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-typecheck-compare/scripts/public-process-measure.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
/usr/bin/time --version
node tools/benchmarks/scripts/public-mapper-process-pair.ts \
  --base "$BASE_VERSION" --head "$HEAD_VERSION" --runs "$RUNS" \
  --root "$RUNNER_TEMP/public-process-roots" --out "$RUNNER_TEMP/public-process-out"
cat "$RUNNER_TEMP/public-process-out/report.md" >> "$GITHUB_STEP_SUMMARY"
