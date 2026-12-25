#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-canonical-corpus-divergence/scripts/file-canonical-divergence-issue.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
args=(publish "$OBSERVER" "real-project-$OBSERVER-corpus" "real-project-$OBSERVER-reduction")
if [[ -s "real-project-$OBSERVER-promotion/promotion.json" ]]; then
  args+=("real-project-$OBSERVER-promotion")
fi
node .x/support/compat/github/canonical-corpus-divergence-issue.mjs "${args[@]}"
