#!/usr/bin/env bash
set -euo pipefail
test "$PAIR_HOST_ONLY" = true
test "$PAIR_TARGET" = darwin-arm64
test ! -e "${RUNNER_TEMP}/cached-static-driver"
cp -R .github/qa-cached-static "${RUNNER_TEMP}/cached-static-driver"
git rev-parse HEAD >"${RUNNER_TEMP}/cached-static-driver/driver-commit.txt"
git checkout --detach 839f125761654b5c9a80450f39303d1e350f6846
git diff --exit-code
git diff --cached --exit-code
