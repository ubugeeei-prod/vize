#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-babel/scripts/build-the-actual-source-compiler-and-both-public-package-entrypoints.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
mkdir -p "$RUNNER_TEMP/babel-plugin/packed"
git rev-parse HEAD HEAD^{tree} > "$RUNNER_TEMP/babel-plugin/source.txt"
git log -50 --format='%H %T %P %s' > "$RUNNER_TEMP/babel-plugin/ordered-history.txt"
node --version > "$RUNNER_TEMP/babel-plugin/node-version.txt"
vp run --workspace-root build:native:test
GITHUB_SHA="$SOURCE_SHA" node ffi/node/scripts/native-build-receipt.mjs
vp run --no-cache --filter './builders/babel' build
(cd builders/babel && npm pack --ignore-scripts --pack-destination "$RUNNER_TEMP/babel-plugin/packed" --json) > "$RUNNER_TEMP/babel-plugin/pack.json"
sha256sum "$RUNNER_TEMP/babel-plugin/packed/"*.tgz > "$RUNNER_TEMP/babel-plugin/packed.sha256"
cp ffi/node/.artifacts/native/build-token-receipt.json "$RUNNER_TEMP/babel-plugin/"
