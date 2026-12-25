#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/recheck-quota-before-any-new-crate-write-including-failed-job-recovery.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
git fetch --no-tags --depth=1 origin "$GITHUB_SHA"
mkdir -p "$RUNNER_TEMP/release-quota-tooling"
git archive "$GITHUB_SHA" package.json .x/support/release .x/support/archive .x/support/repository-layout.ts tests/tooling/release/quota-live-legacy-refusal.ts | tar -x -C "$RUNNER_TEMP/release-quota-tooling"
node "$RUNNER_TEMP/release-quota-tooling/.x/support/release/release/main.ts" quota "$RELEASE_VERSION"
