#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-smoke-contracts/execute-the-shared-planner-contract-through-bun.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
for phase in cold warm; do
  /usr/bin/time --verbose --output="$RUNNER_TEMP/bun-planner-$phase.txt" \
    bun test tests/tooling/legacy-fix-fixture-report.test.ts
done
cat "$RUNNER_TEMP"/bun-planner-*.txt
