#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/10-app-e2e/scripts/verify-readiness-merge-sha.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"
echo "Tested merge SHA $EXPECTED_SHA for source head $SOURCE_HEAD_SHA" >> "$GITHUB_STEP_SUMMARY"
