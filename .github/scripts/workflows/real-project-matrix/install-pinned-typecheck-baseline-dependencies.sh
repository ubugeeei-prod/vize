#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/real-project-matrix/install-pinned-typecheck-baseline-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node --experimental-strip-types .x/commands/fixtures/typecheck-dependency-prepare.ts \
  --output-dir "$FIXTURE_REPORT_DIR" \
  --shard-index "$FIXTURE_SHARD_INDEX" \
  --shard-count "$FIXTURE_SHARD_COUNT" \
  --timeout-ms 600000
