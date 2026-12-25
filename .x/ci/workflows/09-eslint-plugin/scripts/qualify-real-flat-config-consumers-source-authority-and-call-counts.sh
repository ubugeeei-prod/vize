#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/09-eslint-plugin/scripts/qualify-real-flat-config-consumers-source-authority-and-call-counts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
node --experimental-strip-types --test linter/adapters/eslint/test/consumer.test.mjs linter/adapters/eslint/test/real-projects.test.ts 2>&1 | tee "$VIZE_ESLINT_EVIDENCE/consumer.log"
(cd linter/adapters/oxlint && vp test run src/file-state.test.ts src/batched-rules.test.ts src/active-rule-collection.test.ts) 2>&1 | tee "$VIZE_ESLINT_EVIDENCE/shared-routing.log"
node linter/adapters/oxlint/src/eslint-acceptance.test.mjs 2>&1 | tee "$VIZE_ESLINT_EVIDENCE/legacy-export.log"
for round in 1 2 3 4 5; do
  node linter/adapters/eslint/test/startup-profile.mjs > "$VIZE_ESLINT_EVIDENCE/startup-$round.json"
done
