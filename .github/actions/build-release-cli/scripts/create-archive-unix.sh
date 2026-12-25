#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/build-release-cli/scripts/create-archive-unix.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if [[ "$RELEASE_TARGET" == *-musl ]]; then
  node .x/ci/commands/github/verify-musl-cli-binary.ts "$RELEASE_TARGET"
fi
node .x/support/github/create-cli-archive.ts "$RELEASE_TARGET" "$RELEASE_ARCHIVE" vize vize-tools vize-lsp
