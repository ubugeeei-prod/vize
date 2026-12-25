#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/unpack-the-release-cli.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
mkdir -p .artifacts/cli
tar -xzf ".artifacts/cli-archive/vize-$TARGET.tar.gz" -C .artifacts/cli
node .x/ci/commands/github/verify-glibc-symbols.ts .artifacts/cli/vize \
  "ffi/node/npm/$PLATFORM/vize-vitrine.$PLATFORM.node"
