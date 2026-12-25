#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/parcel-transformer/authenticate-committed-source-and-observe-the-actual-absent-cargo-target.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
test -z "$(git status --porcelain --untracked-files=normal)"
node .x/support/compat/parcel/native-target.mjs before "$GITHUB_WORKSPACE"
node ffi/node/scripts/build-ci.mjs --request-ci-capture
